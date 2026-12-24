import { describe, expect, test } from 'vitest'
import { table, type Chair, type TableOptions } from './room-kit'

// The shooter with many players: what a creator changes with params alone, and the operation as a team.

/** A table remembers a build by the text of its change, so the params have to stand in it. */
const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>
const of = (c: Chair) => c.ctx as any
const flat = (a: any, b: any) => Math.hypot(a.x - b.x, a.z - b.z)

describe('what a creator changes with params alone', () => {
  const WISHES = [
    ['only one weapon, one hit, at night', { onlyGun: 'marksman', oneHit: 1, matchMood: 'night' }, 'last', { bots: true }],
    ['a small ring and a short match', { ringSize: 0.45 }, 'last', { bots: true, minutes: 2 }],
    ['pistols only, for points, half the computers', { onlyGun: 'pistol', matchSeats: 4 }, 'fight', { bots: true, minutes: 2 }],
    ['two against each other', {}, 'last', { most: 2, bots: true, minutes: 2 }],
    ['in pairs', {}, 'last', { side: 2, bots: true, minutes: 2 }],
  ] as const
  test.each(WISHES)('%s', async (name, change, kind, o) => {
    const pairs = 'side' in o, t = await table('fps', { manifest: params(change), kind, seed: 4, wire: { ping: 90 }, ...o }), all = await t.match(pairs ? 4 : 2) as Chair[], c = of(all[0]!), { room } = c
    const most = 'most' in o ? 2 : (change as { matchSeats?: number }).matchSeats ?? 8
    expect(room.seats).toHaveLength(most)
    expect(c.light.sky.mood).toBe((change as { matchMood?: string }).matchMood ?? 'overcast')
    const only = (change as { onlyGun?: string }).onlyGun
    await t.run(1000)
    if (only) for (const s of room.seats) if (!s.me) expect(room.nameOf(s.player)).toBe(only)
    if (kind === 'last') expect(room.zone.r).toBeCloseTo(66 * ((change as { ringSize?: number }).ringSize ?? 1))
    // Nobody begins next to somebody he fights, and a second later computers are on their way. Pairs begin side by side.
    for (const s of room.seats) for (const q of room.seats) if (s.n < q.n) { const d = flat(s.player.position, q.player.position); if (s.side === q.side) expect(d).toBeLessThan(8); else expect(d, `${s.n} and ${q.n}`).toBeGreaterThan(6) }
    let most1 = 0
    for (let i = 0; i < 60 && !all[0]!.overs.length; i++) { await t.run(4000); most1 = Math.max(most1, room.seats.filter((s: any) => s.player?.dead).length) }
    expect(all[0]!.overs, name).toHaveLength(1)
    expect(most1).toBeGreaterThan(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 180_000)
})

describe('the operation as a team', () => {
  test('stage after stage on every screen, also when the host goes', async () => {
    const t = await table('fps', { kind: 'team', seed: 8, wire: { ping: 100 } }), all = await t.match(3) as Chair[], host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
    const op = (c: Chair) => of(c).room.state.op as number[], men = (c: Chair) => of(c).mobs.list.filter((m: any) => !m.dead).map((m: any) => m.net).sort()
    expect(of(host).room.seats).toHaveLength(4)
    const same = () => { const [a, b] = rest as [Chair, Chair]; const x = men(a), y = men(b); return x.filter((n: number) => !y.includes(n)).length + y.filter((n: number) => !x.includes(n)).length }
    let stage = 0
    for (let i = 0; i < 90 && stage < 1; i++) { await t.run(1000); stage = op(host)?.[1] ?? 0; if (i % 5 === 4) expect(same()).toBeLessThanOrEqual(2) }
    expect(stage, 'the street was never taken').toBeGreaterThanOrEqual(1)
    const scores = all.map((c) => of(c).run.score); expect(Math.max(...scores)).toBeGreaterThan(500)
    host.leave(); await t.run(3000)
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    const next = rest.find((c) => c.host)!, was = op(next)!.slice(0, 2).join()
    for (let i = 0; i < 120 && op(next)!.slice(0, 2).join() === was; i++) { await t.run(1000); if (i % 5 === 4) expect(same()).toBeLessThanOrEqual(2) }
    expect(op(next)!.slice(0, 2).join(), 'nothing went on after the host had gone').not.toBe(was)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)
})
