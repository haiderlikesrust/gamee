import { describe, expect, test } from 'vitest'

// The same help in all four races: he steers and gives gas, the help pushes only near the edge and slows down before a bend.
// Alone on the course, so that nothing but the help could turn it.
const GAMES = ['motorsport', 'boatrace', 'bikerace', 'planerace'] as const

describe.each(GAMES)('%s: what the help does by itself', (game) => {
  const open = async () => { const S: any = await (await import(`./${game}-kit`)).stage(), R = game === 'planerace' ? S.sky() : S.road(0); return { S, field: (o = {}) => S.field(R, { n: 1, me: true, laps: 1, ...o }) } }

  test('who is not about to leave the course is never turned', async () => {
    const { field } = await open(), g = field(), c = g.race.own.craft; let most = 0, seen = 0
    g.run(24, (_e: any, r: any) => r.command(1, 0, 0, 0), () => {
      const { spot: o } = c, half = c.course.half(o.s), v = c.velocity, aside = v.x * Math.cos(o.yaw) - v.z * Math.sin(o.yaw)
      // Well inside, and not on his way to the edge. In a bend that would throw him off within a second or two the help may push already.
      const pull = c.speed ** 2 * c.course.bends[Math.round(o.s / c.course.step) % c.course.count], soon = o.side + aside * 1.5 - pull * 0.9
      if (g.race.t < 2 || Math.abs(o.side) > half * 0.5 || Math.abs(soon) > half * 0.6) return
      seen++; most = Math.max(most, Math.abs(c.turn))
    })
    expect(seen).toBeGreaterThan(20); expect(most).toBeLessThan(0.12)
  }, 30_000)

  test('who only holds the gas is last', async () => {
    const { field } = await open(), g = field({ n: 8 }); g.run(300, (_e: any, r: any) => r.command(1, 0, 0, 0)); expect(g.race.own.place).toBe(8)
  }, 60_000)

  test('switched off it leaves him alone', async () => {
    const { field } = await open(), g = field(), c = g.race.own.craft; c.help(false); let most = 0
    g.run(14, (_e: any, r: any) => r.command(1, 0, 0, 0), () => { if (g.race.t > 1) most = Math.max(most, Math.abs(c.turn)) }); expect(most).toBe(0)
  }, 30_000)
})
