import { describe, expect, test } from 'vitest'
import { fits, KNOWN, settle, type ManifestMatch } from '../src/lib/match'
import manifest from '../games/templates/slasher/manifest.json'
import { alone, build, table, trace, type Chair, type TableOptions } from './room-kit'

// The axe game with many players: the same winters for up to four, a golem that wants all of them, and people against each
// other in its courts. Its own test player plays, on a wire that is as slow as a real one.

/** A table remembers a build by the text of its change, so the params have to stand in it. */
const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>
const of = (c: Chair) => c.ctx as any
const foes = (c: Chair) => of(c).mobs.list.filter((m: any) => !m.dead && !m.seat) as any[]
/** The same enemies, each with nearly the same health and at nearly the same place. */
function same(a: Chair, b: Chair) {
  const [x, y] = [foes(a), foes(b)], twin = (m: any) => y.find((q) => q.net === m.net)
  const both = x.filter(twin)
  return { missing: x.length + y.length - 2 * both.length, apart: Math.max(0, ...both.map((m) => Math.hypot(m.position.x - twin(m).position.x, m.position.z - twin(m).position.z))) }
}

describe('together through the winter', () => {
  test('two people and a computer: the same enemies on both screens, court after court, and the golem falls', async () => {
    const t = await table('slasher', { kind: 'team', manifest: params({ winters: 1 }), seed: 2, wire: { ping: 100 } }), all = await t.match(2) as [Chair, Chair]
    expect(of(all[0]).room.seats).toHaveLength(3); expect(of(all[0]).room.seats.filter((s: any) => s.bot)).toHaveLength(1)
    const kinds = new Set<string>()
    let wrong = 0
    for (let i = 0; i < 200 && !all[0].overs.length; i++) {
      await t.run(1000)
      for (const m of foes(all[1])) kinds.add(m.kind)
      const s = same(...all); if (s.missing > 2 || s.apart > 5) wrong++
    }
    expect([...kinds].sort()).toEqual(['bearer', 'beast', 'golem', 'husk'])
    expect(all[0].overs, 'the winter had no end').toHaveLength(1)
    // An enemy that climbs out or falls is on its way for a moment, never for long.
    expect(wrong).toBeLessThan(5)
    for (const c of all) expect(of(c).run.score, 'a golem pays everybody').toBeGreaterThan(6000)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)

  test('more people meet more enemies, and a golem that lasts', async () => {
    const seen: { husks: number; golem: number }[] = []
    for (const people of [2, 4]) {
      const t = await table('slasher', { kind: 'team', manifest: params({ bandSeats: 1 }), seed: 3, wire: { ping: 60 } }), all = await t.match(people) as Chair[]
      let husks = 0; const met = new Set<number>()
      for (let i = 0; i < 12; i++) { await t.run(1000); for (const m of foes(all[0]!)) met.add(m.net); husks = met.size }
      t.close()
      const u = await table('slasher', { kind: 'team', manifest: params({ bandSeats: 1, startArena: 3 }), seed: 3, wire: { ping: 60 } }), at = await u.match(people) as Chair[]
      await u.run(1500)
      seen.push({ husks, golem: foes(at[0]!).find((m) => m.kind === 'golem').maxHealth }); u.close()
    }
    expect(seen[1]!.husks).toBeGreaterThan(seen[0]!.husks)
    expect(seen[1]!.golem / seen[0]!.golem).toBeGreaterThan(1.5)
  }, 240_000)

  test('somebody comes late, then the host leaves: nobody has other enemies, and it goes on to the end', async () => {
    const t = await table('slasher', { kind: 'team', manifest: params({ winters: 1 }), seed: 4, wire: { ping: 150 } }), all = await t.match(2) as Chair[]
    await t.run(20_000)
    const late = await t.sit() as Chair
    await t.run(6000)
    expect(of(late).room.together).toBe(true); expect(same(all[0]!, late).missing).toBeLessThanOrEqual(2)
    const host = all.find((c) => c.host)!, rest = [...all, late].filter((c) => c !== host) as [Chair, Chair]
    host.leave(); await t.run(4000)
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    let wrong = 0
    for (let i = 0; i < 200 && !rest[0].overs.length; i++) { await t.run(1000); if (same(...rest).missing > 2) wrong++ }
    expect(rest[0].overs, 'nothing went on after the host had gone').toHaveLength(1); expect(wrong).toBeLessThan(5)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)

  test('whoever falls is helped up by a computer too, and when all people lie there it is over', async () => {
    const t = await table('slasher', { kind: 'team', manifest: params({ enemyDamage: 2.5, playerHealth: 60 }), seed: 5, wire: { ping: 100 } }), all = await t.match(2, { bot: false }) as Chair[]
    let down = 0, up = 0, was = false
    for (let i = 0; i < 160 && !all[0]!.overs.length; i++) {
      await t.run(1000)
      const lies = of(all[0]!).player.dead
      if (lies && !was) down++
      if (!lies && was) up++
      was = lies
    }
    expect(down).toBeGreaterThan(0); expect(all[0]!.overs, `down ${down} times, up ${up} times`).toHaveLength(1)
    await t.run(2000); expect(all[0]!.page!.text()).toContain('The fire has gone out')
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)
})

describe('people against each other', () => {
  test.each([['last', 2, 6], ['fight', 2, 6], ['last', 8, 8], ['fight', 8, 8]] as const)('%s with %i people', async (kind, people, seats) => {
    const t = await table('slasher', { kind, seed: 6, minutes: kind === 'fight' ? 1 : 0, wire: { ping: 100 } }), all = await t.match(people) as Chair[], { room } = of(all[0]!)
    await t.run(300)
    expect(room.seats).toHaveLength(seats)
    // Nobody begins within reach of an axe.
    for (const s of room.seats) for (const q of room.seats) if (s.n < q.n) expect(Math.hypot(s.player.position.x - q.player.position.x, s.player.position.z - q.player.position.z)).toBeGreaterThan(3)
    expect(foes(all[0]!)).toHaveLength(0)
    for (let i = 0; i < 150 && !all[0]!.overs.length; i++) await t.run(1000)
    expect(all[0]!.overs).toHaveLength(1); await t.run(1000)
    // The program says who has won, and every screen has the same word for it.
    const says = new Set(all.map((c) => JSON.stringify(c.results[0]?.says)))
    expect(says.size).toBe(1)
    // A blow that was parried or rolled away from is answered, so nobody who fights well is doubted.
    if (kind === 'last') expect(all[0]!.results[0]!.says!.slice(0, people)).toEqual(Array(people).fill(1))
    expect(Math.max(...room.seats.map((s: any) => s.beats))).toBeGreaterThan(0)
    expect(t.errors()).toEqual([]); t.close()
  }, 480_000)

  test('a person who does nothing is not left alone, also when he is the host', async () => {
    const t = await table('slasher', { kind: 'last', seed: 1, wire: { ping: 100 } }), all = await t.match(2, { bot: false }) as Chair[]
    for (let i = 0; i < 90 && !all[0]!.overs.length; i++) await t.run(1000)
    expect(all.some((c) => of(c).room.me.out)).toBe(true); expect(t.errors()).toEqual([]); t.close()
  }, 120_000)

  test.each([1, 2])('alone against computers, aloneMatch %i: it starts at once, ends, and is the same when it is played again', async (aloneMatch) => {
    const built = await build('slasher', { manifest: params({ aloneMatch, matchMinutes: 1 }) }), runs: string[] = []
    for (let n = 0; n < 2; n++) {
      const g = await alone(built, { seed: 3, bot: true }), c = g.ctx as any, all: string[] = []
      await g.run(1500)
      expect(c.room.together).toBe(false); expect(c.room.seats).toHaveLength(6); expect(g.page.text()).toMatch(/5 computers/)
      for (let i = 0; i < 60 && c.run.active; i++) { await g.run(2000); all.push(trace(c)) }
      expect(c.run.active, 'the match had no end').toBe(false); expect(g.errors).toEqual([])
      runs.push(all.join('\n') + c.run.score); g.page.close()
    }
    expect(runs[1]).toBe(runs[0])
  }, 240_000)
})

describe('matches a creator shapes', () => {
  const has = manifest.match as ManifestMatch
  test.each([['duel', 2], ['juggernaut', 4], ['team-deathmatch', 4], ['survival', 3], ['boss-raid', 2]] as const)('%s', async (id, people) => {
    const f = fits(settle(KNOWN[id], 8).format, has), format = f.can === 'now' ? settle(KNOWN[id], 8).format : f.instead!
    expect(format.goal.is).toBe(KNOWN[id].goal!.is)
    const quick = { ...format, ...(id === 'survival' && { goal: { is: 'waves' as const, n: 4 } }), ...(id === 'team-deathmatch' && { goal: { is: 'first' as const, of: 'beaten' as const, to: 5 } }) }
    const t = await table('slasher', { formats: [quick], seed: 3, wire: { ping: 100 } }), all = await t.match(people) as Chair[], c = of(all[0]!)
    await t.run(300)
    if (id === 'juggernaut') { const hp = c.room.seats.map((s: any) => s.player.maxHealth); expect(Math.max(...hp) / Math.min(...hp)).toBeCloseTo(6) }
    if (id === 'boss-raid') { await t.run(1500); expect(foes(all[0]!).map((m) => m.kind)).toEqual(['golem']) }
    for (let i = 0; i < 280 && !all[0]!.overs.length; i++) await t.run(1000)
    expect(all[0]!.overs, 'it had no end').toHaveLength(1); await t.run(2000)
    if (id === 'survival') expect(all[0]!.page!.text()).toContain('You held out for 4 waves')
    if (id === 'boss-raid') expect(all[0]!.page!.text()).toContain('The golem has fallen')
    expect(t.errors()).toEqual([]); t.close()
  }, 300_000)
})
