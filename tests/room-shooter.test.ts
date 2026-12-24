import { describe, expect, test } from 'vitest'
import { table, type Chair, type TableOptions } from './room-kit'

// The shooter with many players, on the real rooms program and without a picture: whose hit counts at 50, 150 and
// 300 ms, and what a changed browser can and cannot do. Its other parts: room-shooter-ways, room-shooter-alone.

const of = (c: Chair) => c.ctx as any, me = (c: Chair) => of(c).player, on = (c: Chair, o: Chair) => of(c).room.seats.find((s: any) => s.n === o.seat)
const flat = (a: any, b: any) => Math.hypot(a.x - b.x, a.z - b.z)

/** Two people in the long street, nobody else. Nobody dies, what each hit takes is counted. */
async function duel(pings: number | [number, number], o: TableOptions = {}) {
  const ping = [pings].flat()
  const t = await table('fps', { kind: 'fight', bots: false, seed: 6, minutes: 5, ...o }), [a, b] = await t.match(2, (i) => ({ bot: false, wire: { ping: ping[i] ?? ping[0]! } })) as [Chair, Chair]
  let took = 0, hits = 0
  const p = me(b), real = p.hurt.bind(p)
  p.hurt = (n: number, x: unknown) => { took += n; hits++; real(n, x); p.health = p.maxHealth }
  const stand = (c: Chair, x: number, z: number) => me(c).teleport({ x, y: of(c).physics.groundAt(x, z, 1.4) + 0.02, z })
  stand(a, 0.8, 44); stand(b, 0.8, 30); await t.run(2500)
  return { t, a, b, stand, get took() { return took }, get hits() { return hits }, clear() { took = hits = 0 } }
}

describe('hits between people', () => {
  // The one who fires, the one who runs, and how many of the hits count. A picture older than the
  // 350 ms of the plan counts only while he is still close to that place, so a slow line is a burden, most of all two of them.
  test.each([[50, 50, 1], [150, 150, 1], [300, 50, 0.7], [50, 300, 0.7], [300, 300, 0.35]])('at %i and %i ms whoever is aimed at is hit, also when he runs', async (mine, his, least) => {
    const d = await duel([mine, his]), { t, a, b } = d, him = on(a, b).player
    let shots = 0, off = 0
    for (let i = 0; i < 160; i++) {
      // He runs from one side of the street to the other and back.
      const s = i * 0.05 * 4.2 % 6, x = s < 3 ? s : 6 - s
      me(b).position.x = -0.7 + x; await t.run(50)
      if (i % 5 === 0) { shots++; off = Math.max(off, flat(him.position, me(b).position)); him.foe.hurt(12, { from: me(a).position }) }
    }
    await t.run(1200)
    expect(off, 'he was somewhere else than on the picture, or this proves nothing').toBeGreaterThan(0.25)
    if (process.env.SHOW) console.log(`${mine} and ${his} ms: ${d.hits} of ${shots} count, the picture is up to ${off.toFixed(2)} m behind`)
    expect(d.hits / shots).toBeGreaterThanOrEqual(least)
    expect(d.took).toBeCloseTo(d.hits * 12, 1)
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('a changed browser: too strong, through walls, from far away, from where it is not, all at once', async () => {
    const d = await duel(80), { t, a, b } = d, seat = on(a, b), room = of(a).room, from = me(a)
    const tries = async (n: number, hit: () => void) => { d.clear(); for (let i = 0; i < n; i++) { hit(); await t.run(120) } await t.run(500); return d.hits }
    const say = (amount: number, at = seat.player.position) => room.blow(Object.create(seat, { player: { value: { position: at, maxHealth: 100, dead: false } } }), amount, { from: from.position, by: room.me.n }, {})
    expect(await tries(5, () => say(20)), 'an honest one counts').toBe(5)
    expect(await tries(5, () => say(5000)), 'no weapon of the game is so strong').toBe(0)
    expect(await tries(5, () => say(20, { x: 0.8, y: 0, z: 12 })), 'he was never there').toBe(0)
    // As fast as the wire allows: not much more than one health a second.
    d.clear(); for (let i = 0; i < 60; i++) { say(30); await t.run(16) } await t.run(600)
    expect(d.took).toBeLessThan(100 + 1.25 * 100 * 1.6)
    // Behind the houses.
    d.stand(b, -24, 1); await t.run(1500)
    expect(of(b).physics.sees(me(b).eye, me(a).eye)).toBe(false)
    expect(await tries(6, () => say(20)), 'a wall stands between them').toBe(0)
    expect(await tries(6, () => room.blow(seat, 20, { from: from.position, by: null }, {})), 'only the host speaks for enemies').toBe(room.host ? d.hits : 0)
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test('whoever falls has fallen once, and leaves his gun where he stood', async () => {
    const t = await table('fps', { kind: 'last', bots: false, seed: 9, wire: { ping: 120 } }), all = await t.match(3, { bot: false }) as Chair[], [a, b, c] = all as [Chair, Chair, Chair]
    const stand = (x: Chair, px: number, z: number) => me(x).teleport({ x: px, y: of(x).physics.groundAt(px, z, 1.4) + 0.02, z })
    stand(a, 0.8, 44); stand(b, 0.8, 30); stand(c, -4, 18); await t.run(1500)
    const heard = all.map((x) => { const l: string[] = [], r = of(x).room, emit = r.emit.bind(r); r.emit = (name: string, by: number, who: any, ...more: unknown[]) => { if (name === 'beaten') l.push(`${by}>${who.n}`); return emit(name, by, who, ...more) }; return l })
    // Three more of the same burst are on their way when he falls.
    for (let i = 0; i < 9; i++) { on(a, b).player?.foe?.hurt(17, { from: me(a).position }); await t.run(40) }
    await t.run(1500)
    expect(heard).toEqual([1, 2, 3].map(() => [`${a.seat}>${b.seat}`]))
    expect(all.map((x) => of(x).room.seats.find((s: any) => s.n === b.seat).out)).toEqual([true, true, true])
    expect(all.map((x) => of(x).run.score)).toEqual([100, 0, 0])
    expect(t.errors()).toEqual([]); t.close()
  }, 120_000)
})

// A match of two that is over in less than 30 seconds has no winner. Before this, beginners who stood still fell after 7 to 10
// seconds in 5 of 6 matches, always to a computer, and nobody got the prize.
test('last one standing: computers leave people alone for the first half minute, and not after it', async () => {
  const fell: number[] = []
  for (const seed of [7, 31]) {
    const t = await table('fps', { kind: 'last', seed, minutes: 4 }), two = await t.match(2, () => ({ bot: false, wire: { ping: 60 } }))
    let at = 99; for (let i = 1; i < 75 && at === 99; i++) { await t.run(1000); if (two.some((c) => me(c).dead || !of(c).run.active)) at = i }
    fell.push(at); expect(t.errors()).toEqual([]); t.close()
  }
  expect(Math.min(...fell), String(fell)).toBeGreaterThan(33); expect(Math.min(...fell), 'after that they are in the match like everybody else').toBeLessThan(75)
}, 240_000)
