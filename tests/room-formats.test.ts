import { describe, expect, test } from 'vitest'
import { fits, settle, KNOWN, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { readFileSync } from 'node:fs'
import { abilityOf } from '../src/lib/match'
import { manifestSchema } from '../src/lib/types'
import { table, type Chair, type SitOptions, type TableOptions } from './room-kit'

// Formats of a creator in the real shooter, on the real rooms program, without a picture: who stands where, who can hurt
// whom, who comes back, who gets helped up, rounds, roles, the ring and the end.

const of = (c: Chair) => c.ctx as any, me = (c: Chair) => of(c).player, room = (c: Chair) => of(c).room, seat = (c: Chair, n: number) => room(c).seats.find((s: any) => s.n === n)
const manifestOf = (id: string) => { const m = manifestSchema.parse(JSON.parse(readFileSync(`${import.meta.dirname}/../games/templates/${id}/manifest.json`, 'utf8'))); return abilityOf(m.rooms, m.match) }
const flat = (a: any, b: any) => Math.hypot(a.x - b.x, a.z - b.z)
const make = (d: MatchDraft, most = 24): MatchFormat => settle({ id: 'own', name: 'Own', ...d }, most).format
/** As strong as it needs to be, but never stronger than the hardest gun of the game, so everybody believes it. */
async function beat(t: Awaited<ReturnType<typeof table>>, a: Chair, b: Chair) {
  const { x, y, z } = me(b).position
  me(a).teleport({ x, y, z: z + 3 }); await t.run(700)
  for (let i = 0; i < 40 && !me(b).dead && !seat(b, b.seat).out; i++) { me(b).safe = 0; seat(a, b.seat).player.foe.hurt(30, { from: me(a).position, by: a.seat }); await t.run(250) }
  await t.run(400)
}
const still = (wire = 60) => (): SitOptions => ({ bot: false, wire: { ping: wire } })
const play = (f: MatchFormat, n: number, o: TableOptions = {}, s: (i: number) => SitOptions = still()) => table('fps', { formats: [f], seed: 5, ...o }).then(async (t) => ({ t, all: await t.match(n, s) }))

describe('duo vs duo in the shooter', () => {
  const f = make({ sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'last' }, people: { least: 2, most: 4 }, rounds: { of: 3, win: 'best', swap: false }, ring: 'normal', fill: 0 })
  test('friends who came together stand beside each other, cannot hurt each other, help each other up, and the rounds are counted', async () => {
    const { t, all } = await play(f, 4, {}, (i) => ({ ...still()(), party: `party-000${i % 2}` })), [a] = all as [Chair]
    await t.run(600)
    // Every screen has drawn the same sides.
    expect(await t.agree((c) => room(c).seats.map((s: any) => [s.n, s.side]))).toHaveLength(4)
    const side = (c: Chair) => room(c).me.side as number, mate = all.find((c) => c !== a && side(c) === side(a))!, foes = all.filter((c) => side(c) !== side(a))
    expect(all.indexOf(mate) % 2).toBe(all.indexOf(a) % 2)
    expect(foes).toHaveLength(2)
    expect(flat(me(a).position, me(mate).position)).toBeLessThan(6)
    expect(flat(me(a).position, me(foes[0]!).position)).toBeGreaterThan(20)
    expect(seat(a, mate.seat).player.foe).toBeNull()
    expect(seat(a, foes[0]!.seat).player.foe).not.toBeNull()
    room(a).blow(seat(a, mate.seat), 30, { from: me(a).position, by: a.seat }); await t.run(500)
    expect(me(mate).health).toBe(me(mate).maxHealth)
    // Down is not out while a friend stands. He is got up where he lies.
    await beat(t, foes[0]!, a)
    expect(await t.agree((c) => [seat(c, a.seat).down >= 0, seat(c, a.seat).out])).toEqual([true, false])
    const at = me(a).position.clone()
    me(mate).teleport({ x: at.x + 1, y: at.y, z: at.z }); await t.run(600)
    for (let i = 0; i < 60 && me(a).dead; i++) { room(mate).helps(room(mate).me, seat(mate, a.seat), 0.1); await t.run(50) }
    await t.run(400)
    expect([me(a).dead, flat(me(a).position, at) < 2]).toEqual([false, true])
    // The whole side goes down: that is the round.
    await beat(t, foes[0]!, a); await beat(t, foes[0]!, mate)
    expect(await t.until(() => all.every((c) => room(c).round === 1), 8000)).toBe(true)
    expect(await t.agree((c) => room(c).won)).toEqual([side(foes[0]!)])
    expect(await t.until(() => all.every((c) => room(c).clock() > 0.5), 12_000)).toBe(true)
    expect(all.every((c) => !me(c).dead && me(c).health === me(c).maxHealth)).toBe(true)
    const [x, y] = foes.map((c) => c) as [Chair, Chair]
    await beat(t, x, a); await beat(t, y, mate)
    expect(await t.until(() => all.every((c) => c.overs.length === 1), 10_000)).toBe(true)
    await t.run(1500)
    const r = t.bench.lobby.matches([a.asks[0]!.match], t.time.now())[0]! as any
    expect(r.receipt.rounds).toHaveLength(2)
    expect(t.errors()).toEqual([]); t.close()
  }, 240_000)
})

test('three sides, coming back, the first side with so many: everybody of it has won', async () => {
  const f = make({ sides: { as: 'equal', of: 2, count: 3 }, goal: { is: 'first', of: 'beaten', to: 3 }, people: { least: 2, most: 6 }, beaten: { then: 'back', after: 2, help: false }, fill: 0, time: { minutes: 5, up: 'best' } })
  const { t, all } = await play(f, 6), [a] = all as [Chair], side = (c: Chair) => room(c).me.side as number, mate = all.find((c) => c !== a && side(c) === side(a))!, foes = all.filter((c) => side(c) !== side(a))
  expect(new Set(all.map(side)).size).toBe(3)
  await beat(t, a, foes[0]!)
  expect(await t.agree((c) => room(c).tally(side(a)))).toBe(1)
  expect(await t.until(() => !me(foes[0]!).dead, 6000)).toBe(true)
  await beat(t, mate, foes[1]!); await beat(t, a, foes[2]!)
  expect(await t.until(() => all.every((c) => c.overs.length === 1), 8000)).toBe(true)
  const says = all.map((c) => c.results.at(-1)!.says!)
  expect(says.every((s) => JSON.stringify(s) === JSON.stringify(says[0]))).toBe(true)
  expect(all.map((c) => says[0]![c.seat] === 1)).toEqual(all.map((c) => side(c) === side(a)))
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)

test('one juggernaut against all: he can take more, hits harder and is slower on every screen', async () => {
  const f = make({ ...KNOWN.juggernaut, people: { least: 3, most: 6 }, fill: 0 }), { t, all } = await play(f, 4), big = all.find((c) => room(c).me.role === 'Juggernaut')!, rest = all.filter((c) => c !== big)
  expect(all.filter((c) => room(c).me.role === 'Juggernaut')).toHaveLength(1)
  expect(new Set(rest.map((c) => room(c).me.side)).size).toBe(1)
  await t.run(500)
  expect(await t.agree((c) => Math.round((c === big ? me(c) : seat(c, big.seat).player).maxHealth))).toBe(me(rest[0]!).maxHealth * 6)
  expect(me(big).speedScale / me(rest[0]!).speedScale).toBeCloseTo(0.8, 2)
  const { x, y, z } = me(rest[0]!).position; me(big).teleport({ x, y, z: z + 3 }); await t.run(700)
  me(rest[0]!).safe = 0; seat(big, rest[0]!.seat).player.foe.hurt(20, { from: me(big).position, by: big.seat }); await t.run(300)
  expect(me(rest[0]!).maxHealth - me(rest[0]!).health).toBeGreaterThan(24)
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)

test('a battle royale in squads with computers: one person, eleven computers on three sides, and it ends by itself', async () => {
  const f = make({ ...KNOWN.squads, people: { least: 2, most: 24 }, fill: 12, time: { minutes: 3, up: 'best' } }), { t, all } = await play(f, 2, { seed: 8 }, () => ({ wire: { ping: 60 } })), [a] = all as [Chair]
  const sides = room(a).seats.map((s: any) => s.side) as number[]
  expect(sides).toHaveLength(12)
  expect([0, 1, 2].map((n) => sides.filter((s) => s === n).length)).toEqual([4, 4, 4])
  expect(room(a).zone).not.toBeNull()
  expect(await t.until(() => all.every((c) => c.overs.length >= 1), 260_000)).toBe(true)
  expect(t.errors()).toEqual([]); t.close()
}, 400_000)

test('a gun game: a new gun with everybody who is beaten, for people and computers', async () => {
  const f = make({ ...KNOWN['gun-game'], goal: { is: 'first', of: 'beaten', to: 6 }, people: { least: 2, most: 4 }, fill: 0 }), { t, all } = await play(f, 2), [a, b] = all as [Chair, Chair], held = () => room(a).nameOf ? room(a).table && room(a).held : null
  const first = held(); await beat(t, a, b); await t.run(1500)
  expect(held()).not.toBe(first)
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)

test('the shooter does what its manifest says, and nothing else', async () => {
  const t = await table('fps', { formats: [make(KNOWN.solo)] }), has = (t.built.manifest as any).match
  const can = Object.entries(KNOWN).filter(([id, d]) => fits(make({ ...d, id }), has).can === 'now').map(([id]) => id)
  expect(can.toSorted()).toEqual(['battle-royale', 'duel', 'duos', 'free-for-all', 'gun-game', 'juggernaut', 'solo', 'squads', 'team-deathmatch'])
  t.close()
})

describe('sides in a race', () => {
  test.each(['all', 'first'] as const)('two against two, and what counts is: %s', async (counts) => {
    const f = make({ sides: { as: 'equal', of: 2, count: 2 }, goal: { is: 'finish', counts }, people: { least: 2, most: 4 }, fill: 4 }, 8)
    expect(fits(f, manifestOf('racer')).can).toBe('now')
    const t = await table('racer', { formats: [f], seed: 9, dials: { laps: 1 } }), all = await t.match(4), side = (c: Chair) => room(c).me.side as number
    expect(new Set(all.map(side)).size).toBe(2)
    // Karts of one side have one colour, and it is another one than that of the others.
    expect(await t.agree((c) => new Set(room(c).seats.map((s: any) => `${s.side} ${s.color}`)).size)).toBe(2)
    expect(await t.until(() => all.every((c) => c.overs.length > 0), 260_000)).toBe(true)
    await t.run(1500)
    const says = all.map((c) => c.results[0]!.says!)
    for (const s of says) expect(s).toEqual(says[0])
    const place = (c: Chair) => says[0]![c.seat]!, home = (c: Chair) => (room(all[0]!) as any).homes.get(c.seat)?.t ?? Infinity
    for (const c of all) for (const d of all) if (side(c) === side(d)) expect(place(c)).toBe(place(d))
    const quick = all.toSorted((a, b) => home(a) - home(b))
    if (counts === 'first') expect(place(quick[0]!)).toBe(1)
    else { const worth = (n: number) => quick.reduce((sum, c, i) => sum + (side(c) === n && home(c) < Infinity ? 4 - i : 0), 0); expect(place(all[0]!) === 1).toBe(worth(side(all[0]!)) >= worth(1 - side(all[0]!))) }
    expect(all.map((c) => c.page!.text('.cg-room .mid')).join()).not.toMatch(/You won/)
    expect(t.errors()).toEqual([]); t.close()
  }, 400_000)
})
