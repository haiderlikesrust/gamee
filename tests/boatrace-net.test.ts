import { writeSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import boatrace from '../games/templates/boatrace/manifest.json'
import { manifestMatchSchema, readyFor } from '../src/lib/match'
import { part, RACE, watcher, type Race } from './boatrace-race'
import { table, type Chair } from './room-kit'

// games/templates/boatrace/net.js over the real rooms program: what a person sees of the others, and that the race ends the same for all.

const race = (c: Chair) => (c.ctx as unknown as { race: Race }).race
const lines = (c: Chair) => (c.ctx as unknown as { lines: [string, number, number, unknown][] }).lines
const order = (c: Chair) => race(c).order().map((e) => e.seat.n).join()
/** The race as the real game offers it: whoever comes late is in the next one. */
const formats = [readyFor(manifestMatchSchema.parse(boatrace.match)).find((f) => f.id === 'race')!]
const say = (s: string) => { writeSync(2, `${s}\n`) }
const kb = (n: number) => (n / 1024).toFixed(1)

describe.each([{ ping: 40, fps: 240 }, { ping: 120, fps: 143 }, { ping: 250, fps: 60 }])('eight people at $ping ms, 40 ms more or less, 3 % lost, $fps pictures a second', ({ ping, fps }) => {
  test('nobody jumps, and all of them see the same end', async () => {
    const t = await table(RACE(), { formats, seed: 7 + ping, wire: { ping, loss: 0.03, jitter: 40 / ping } }), eyes = Array.from({ length: 8 }, watcher)
    const all = await t.match(8, (i) => ({ sees: eyes[i]!.sees, fps: i < 2 ? fps : 60 })), ways: number[] = [], sent = all.map((c) => [c.up.bytes, c.down.bytes] as const), from = race(all[0]!).t
    await t.until(() => race(all[0]!).state !== 'lights' && race(all[0]!).t > 0, 10_000)
    const lit = all.map((c) => lines(c).find((l) => l[0] === 'green')?.[1] ?? NaN)
    let bytes: string[] = []
    while (!all.every((c) => c.overs.length) && race(all[0]!).t < 300 && !t.errors().length) {
      await t.run(500); const [a, b] = [race(all[0]!), race(all[1]!)]
      if (a.t > 4 && !a.order()[0]!.time) { for (const [i, e] of a.cars.entries()) ways.push(Math.abs(e.way - b.cars[i]!.way)); const s = a.t - from; bytes = all.map((c, i) => `${kb((c.up.bytes - sent[i]![0]) / s)}/${kb((c.down.bytes - sent[i]![1]) / s)}`) }
    }
    await t.run(1500); expect(t.errors()).toEqual([])
    const away = eyes.flatMap((e) => e.out.away), shake = eyes.flatMap((e) => e.out.shake), worst = eyes.map((e) => e.out.worst).toSorted((a, b) => b.away - a.away)[0]!
    say(`8 people ${ping} ms: a rival off his line from one picture to the next: half ${part(away, 0.5).toFixed(3)} m, 99 % ${part(away, 0.99).toFixed(3)}, worst ${worst.away.toFixed(2)} (seat ${worst.seat} at ${worst.t.toFixed(1)} s) in ${away.length} looks; speed seen changes by 99 % ${part(shake, 0.99).toFixed(2)}, worst ${part(shake, 1).toFixed(1)} m/s; jumped after a silence ${all.map((c) => (c.ctx as unknown as { net: { followers: { jumps: number }[] } }).net.followers.reduce((n, f) => n + f.jumps, 0))}; way on two screens 95 % ${part(ways, 0.95).toFixed(2)}, worst ${part(ways, 1).toFixed(2)} m; KB/s up/down ${bytes.join(' ')}; most in a second ${kb(Math.max(...all.map((c) => c.up.most)))}/${kb(Math.max(...all.map((c) => c.down.most)))}; first home ${Math.min(...race(all[0]!).cars.filter((e) => e.time).map((e) => e.time)).toFixed(1)} s; order ${all.map(order).join(' | ')}; says ${JSON.stringify(all.map((c) => c.results[0]?.says))}`)
    expect(Math.max(...lit) - Math.min(...lit)).toBeLessThan(0.05)
    // Fourteen metres of hull on waves, knocked about by others: a bit more than a car, still far below what an eye sees at 160 km/h.
    expect(worst.away).toBeLessThan(ping > 200 ? 2 : 0.8); expect(part(away, 0.99)).toBeLessThan(ping > 200 ? 0.3 : 0.1)
    expect(new Set(all.map(order)).size).toBe(1)
    for (const c of all) expect(c.results[0]?.says).toEqual(all[0]!.results[0]?.says)
    for (const c of all) expect(c.results[0]?.says?.slice(0, 8).toSorted((x, y) => x - y)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  }, 600_000)
})

test('a push is always one that he sees: a rival touches him on his own screen, or the rail does', async () => {
  const was = new Map<number, { x: number; z: number }>(), hits: { near: number; rail: number; dv: number; t: number }[] = []
  const sees = (i: number) => (ctx: unknown) => {
    const { race: r, room } = ctx as { race?: Race; room: { playing: boolean } }; if (!r?.own || !room.playing || r.t < 1) return
    const c = r.own.craft, v = c.velocity, w = was.get(i); was.set(i, { x: v.x, z: v.z })
    if (!w || c.ghost > 0) return
    // More than water does in a sixtieth of a second.
    const dv = Math.hypot(v.x - w.x, v.z - w.z); if (dv < 0.9) return
    const half = (r.course as unknown as { half(s: number): number }).half(c.spot.s)
    hits.push({ dv, t: r.t, rail: half - Math.abs(c.spot.side), near: Math.min(...r.cars.filter((e) => !e.me).map((e) => e.craft.position.distanceTo(c.position))) })
  }
  const t = await table(RACE(), { formats, seed: 21, wire: { ping: 150, loss: 0.02, jitter: 0.25 }, dials: { laps: 1, spread: 0 } }); await t.match(6, (i) => ({ sees: sees(i) })); await t.run(75_000); expect(t.errors()).toEqual([])
  const cars = hits.filter((h) => h.near < 15.5), rail = hits.filter((h) => h.near >= 15.5 && h.rail < 2.5), none = hits.filter((h) => h.near >= 15.5 && h.rail >= 2.5)
  say(`pushes above 0.9 m/s in a step: ${hits.length}, by a rival that he sees ${cars.length}, by the rail ${rail.length}, by nothing ${none.length} ${JSON.stringify(none.slice(0, 4))}; hard ones ${JSON.stringify(hits.filter((h) => h.dv > 6).slice(0, 6))}; hardest ${Math.max(0, ...hits.map((h) => h.dv)).toFixed(1)} m/s`)
  expect(none).toEqual([]); expect(cars.length).toBeGreaterThan(0)
}, 300_000)

describe('people come and go', () => {
  const wire = { ping: 100, loss: 0.02, jitter: 0.3 }
  test('the host leaves: his computers and his own car are driven on without a jump', async () => {
    const t = await table(RACE(), { formats, seed: 5, wire }), eyes = [watcher(), watcher(), watcher()], all = await t.match(3, (i) => ({ sees: eyes[i]!.sees })), i = all.findIndex((c) => c.host), rest = all.filter((_, k) => k !== i)
    await t.run(35_000); const was = race(rest[0]!).cars.map((e) => e.way); all[i]!.leave(); await t.run(15_000)
    const gone = race(rest[0]!).cars.map((e, k) => e.way - was[k]!), away = eyes.flatMap((e, k) => (k === i ? [] : e.out.away))
    say(`host leaves: metres in 15 s ${gone.map((g) => g.toFixed(0))}, a rival off his line worst ${part(away, 1).toFixed(2)} m`)
    for (const g of gone) expect(g).toBeGreaterThan(250)
    expect(part(away, 1)).toBeLessThan(0.6); race(rest[0]!).cars.forEach((e, k) => expect(Math.abs(e.way - race(rest[1]!).cars[k]!.way)).toBeLessThan(8)); expect(t.errors()).toEqual([])
  }, 300_000)

  test('a line that breaks for five seconds and a reload: both go on in the same race', async () => {
    const t = await table(RACE(), { formats, seed: 9, wire }), eyes = [watcher(), watcher(), watcher()], all = await t.match(3, (i) => ({ sees: eyes[i]!.sees })), [a, b, c] = all as [Chair, Chair, Chair]
    await t.run(30_000); const n = race(b).own.seat.n, at = race(b).own.way; b.cut(5000); await t.run(9000)
    const seen = race(a).cars.find((e) => e.seat.n === n)!; say(`cut: own way ${at.toFixed(0)} to ${race(b).own.way.toFixed(0)}, on the other screen ${seen.way.toFixed(0)}`)
    expect(race(b).own.way).toBeGreaterThan(at + 150); expect(Math.abs(seen.way - race(b).own.way)).toBeLessThan(10)
    const m = race(c).own.seat.n, before = race(c).own.way; c.reload(); expect(await t.until(() => c.ready && c.room.playing && !!race(c)?.own, 15_000)).toBe(true); await t.run(8000)
    say(`reload: own way ${before.toFixed(0)} to ${race(c).own.way.toFixed(0)}, gate ${race(c).own.craft.gate}, on the other screen ${race(a).cars.find((e) => e.seat.n === m)!.way.toFixed(0)}`)
    expect(race(c).own.way).toBeGreaterThan(before - 60); expect(Math.abs(race(a).cars.find((e) => e.seat.n === m)!.way - race(c).own.way)).toBeLessThan(10); expect(t.errors()).toEqual([])
  }, 300_000)

  test.each([3, 3.04, 3.2])('the host changes in the moment of green (%d s after the countdown began): all cars drive', async (after) => {
    const lines = [0, 1].map(() => ({ ping: 100, loss: 0, jitter: 0.3 })), t = await table(RACE(), { formats, seed: 5, wire: { ping: 100 } }), all: Chair[] = []
    for (const w of lines) all.push(await t.sit({ wire: w, quick: true }))
    // Five seconds after his line got bad somebody else is host, and that one still knows the computers as they stood on the grid.
    await t.until(() => all.some((c) => c.info?.phase === 'countdown'), 40_000); await t.run(after * 1000); const was = all.findIndex((c) => c.host); lines[was]!.ping = 400
    expect(await t.until(() => all.every((c) => c.ready && c.room.playing && !!race(c)), 40_000)).toBe(true); await t.run(15_000)
    expect(all.findIndex((c) => c.host)).not.toBe(was); for (const c of all) for (const e of race(c).cars) expect(e.way).toBeGreaterThan(100); expect(t.errors()).toEqual([])
  }, 300_000)

  test('who comes late to a private lobby waits, and drives in the next race', async () => {
    const t = await table(RACE(), { formats, seed: 11, wire, met: 'link' }), one = await t.sit(); await t.until(() => one.code !== null, 5000); const all = [one, await t.sit({ room: one.code })]
    await t.until(() => all.every((c) => c.ready), 10_000); for (const c of all) c.say({ t: 'start' })
    expect(await t.until(() => all.every((c) => c.room.playing), 30_000)).toBe(true); await t.run(25_000); expect(all.map((c) => c.room.playing)).toEqual([true, true])
    const late = await t.sit({ room: all[0]!.code }); await t.run(8000)
    say(`late: phase ${late.info?.phase}, same room ${late.code === all[0]!.code}, playing ${late.room?.playing}, seat ${late.seat}, info ${JSON.stringify(late.info).slice(0, 500)}`)
    expect(late.code).toBe(all[0]!.code); expect(late.room.playing).toBe(false); expect(race(all[0]!).cars.filter((e) => !e.seat.bot).length).toBe(2)
    expect(await t.until(() => all.every((c) => c.overs.length > 0), 240_000)).toBe(true); expect(await t.until(() => { for (const c of [...all, late]) if (c.info?.phase !== 'match') c.say({ t: 'start' }); return late.room.playing && !!race(late)?.own }, 90_000)).toBe(true); expect(t.errors()).toEqual([])
  }, 300_000)
})
