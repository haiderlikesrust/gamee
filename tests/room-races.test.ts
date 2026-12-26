import { describe, expect, test } from 'vitest'
import { settle } from '../src/lib/match'
import { table, type Chair } from './room-kit'

// What the climb and the run over the roofs have in common when somebody leaves, looks away, loads the page again, or
// says something that is not true. How each of them is played is in room-dash.test.ts and room-runner.test.ts.

const line = (c: Chair) => c.page!.text('.cg-wave') ?? '', home = (c: Chair) => /Through|race ends/.test(line(c))
const points = (c: Chair, n: number) => c.room.seats.find((s) => s.n === n)!.score
const far = (c: Chair, n: number) => c.room.seats.find((s) => s.n === n)!.player!.position.z
/** The place that stood in big letters when he came in. */
const said = (c: Chair) => Number(/(\d)(?:st|nd|rd|th) place/.exec(c.page!.text('.cg-banner') ?? '')?.[1] ?? 0)
const done = (all: Chair[]) => () => all.every((c) => c.results.length > 0)

describe.each(['dash', 'runner'])('%s', (game) => {
  test('everybody on a side has a body of his own, and each is where he is', async () => {
    const two = settle({ id: 'own', name: 'Own', sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'finish', counts: 'all' }, people: { least: 2, most: 4 }, fill: 4 } as never, 8).format
    const t = await table(game, { formats: [two], seed: 4 }), all = await t.match(3)
    await t.run(9000)
    for (const c of all) {
      const others = c.room.seats.filter((s) => !s.me), bodies = others.map((s) => (s.player as any).body.object)
      expect(others.length).toBe(3)
      expect(new Set(bodies).size).toBe(3)
      others.forEach((s, i) => expect(Math.abs(bodies[i].position.z - s.player!.position.z)).toBeLessThan(1.5))
    }
    expect(t.errors()).toEqual([])
    t.close()
  }, 60_000)

  test('for points: whoever leads the match leaves, and nobody loses a point by it. A new person begins with none of the computer', async () => {
    const t = await table(game, { seed: 8, kind: 'fight', minutes: 1, wire: { ping: 80 } }), all = await t.match(3)
    await t.run(24_000)
    const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), seats = rest[0]!.room.seats.map((s) => s.n), before = seats.map((n) => points(rest[0]!, n)), most = Math.max(...before)
    expect(Math.min(...before)).toBeGreaterThan(400)
    host.leave()
    for (let i = 0; i < 4; i++) {
      await t.run(1500)
      // They go on from what they had: nothing is lost, and nothing is counted twice.
      for (const c of rest) seats.forEach((n, k) => { expect(points(c, n), `seat ${n}`).toBeGreaterThanOrEqual(before[k]!); expect(points(c, n), `seat ${n}`).toBeLessThan(before[k]! + most * 0.8 + 900) })
    }
    const late = await t.sit()
    expect(await t.until(() => late.room?.playing && late.room.seats.some((s) => s.me), 9000)).toBe(true)
    await t.run(1500)
    for (const c of rest) expect(Math.abs(points(c, late.seat) - points(late, late.seat))).toBeLessThan(700)
    const here = [...rest, late]
    expect(await t.until(done(here), 60_000)).toBe(true)
    for (const c of here) expect(c.results[0]!.says).toEqual(here[0]!.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('the first one looks away or loads the page again behind the goal: he stays the first one, everywhere', async () => {
    const t = await table(game, { seed: 21, kind: 'race', wire: { ping: 100, loss: 0.01 } }), all = await t.match(3), slow = all[2]!, [one, two] = all as [Chair, Chair]
    // One of them is held up on the way, so the race goes on for a while.
    await t.run(15_000); slow.hide(true); await t.run(30_000); slow.hide(false)
    // The very moment he is through, his tab is hidden.
    expect(await t.until(() => home(one), 90_000)).toBe(true)
    one.hide(true)
    expect(await t.until(() => home(two), 30_000)).toBe(true)
    const wait = () => Number(/ends in (\d+)/.exec(line(two))?.[1])
    await t.run(3000)
    expect(wait()).toBeGreaterThan(30); expect(wait()).toBeLessThanOrEqual(45)
    const place = said(two)
    two.reload()
    expect(await t.until(() => !!two.ready && two.room.playing && home(two), 15_000)).toBe(true)
    await t.run(1500)
    // He stands behind the goal again and need not run the whole way once more.
    expect(said(two)).toBe(place)
    expect(far(two, two.seat)).toBeGreaterThan(game === 'dash' ? 1000 : 390)
    expect(Math.abs(far(two, two.seat) - far(slow, two.seat))).toBeLessThan(3)
    one.hide(false)
    expect(await t.until(done(all), 90_000)).toBe(true)
    const says = one.results[0]!.says!
    for (const c of all) expect(c.results[0]!.says).toEqual(says)
    expect(says[slow.seat]).toBe(3); expect(says[two.seat]).toBe(place); expect(Math.min(says[one.seat]!, says[two.seat]!)).toBe(1)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)

  test('a hidden screen still sees who has arrived', async () => {
    const t = await table(game, { seed: 22, kind: 'race', wire: { ping: 60 } }), all = await t.match(3), off = all[1]!
    // Hidden just before the first ones come in, so it hears that they have arrived without having seen the last part of the way.
    await t.until(() => Number(/(\d+) m/.exec(line(all[0]!))?.[1] ?? 999) < (game === 'dash' ? 60 : 25), 100_000)
    off.hide(true); await t.run(3800); off.hide(false)
    expect(await t.until(done(all), 90_000)).toBe(true)
    for (const c of all) expect(c.results[0]!.says).toEqual(all[0]!.results[0]!.says)
    expect(t.errors()).toEqual([])
    t.close()
  }, 120_000)
})

describe('the goal of the roofs', () => {
  test('two who come in at the same moment share the place, in big letters and in the table', async () => {
    const t = await table('dash', { seed: 21, kind: 'race' }), all = await t.match(2)
    // Late enough that an arrival is believed.
    await t.run(30_000)
    for (const c of all) { const me = c.ctx.player as any, goal = Number(/(\d+) m/.exec(line(c))![1]) + me.position.z; me.onPlaced({ x: 0, y: 0, z: goal - 60 }) }
    await t.run(200)
    for (const c of all) { const me = c.ctx.player as any; me.course.clear(0, 1e6); me.position.set(0, 0, me.course.end.z - 25); me.lane = 0; me.pace = me.rush = me.hurry = 1 }
    await t.run(2600)
    expect(all.map(said)).toEqual([1, 1])
    expect(await t.until(done(all), 20_000)).toBe(true)
    for (const c of all) expect(c.results[0]!.says!.slice(0, 2)).toEqual([1, 1])
    t.close()
  }, 60_000)

  test('a changed browser is not believed after twenty seconds, wherever it says that it is', async () => {
    const t = await table('dash', { seed: 23, kind: 'race' }), [a, b, c] = await t.match(3) as [Chair, Chair, Chair], x = b.ctx as any
    await t.run(20_000)
    x.player.position.z += 700
    await t.run(600)
    x.room.send('home', x.time.now, { now: true })
    await t.run(600)
    for (const o of [a, c]) expect(o.page!.text('.cg-toasts')).not.toContain('has finished')
    expect(await t.until(done([a, c]), 90_000)).toBe(true)
    for (const o of [a, c]) expect(o.results[0]!.says![b.seat]).toBe(3)
    t.close()
  }, 120_000)
})
