import { describe, expect, test } from 'vitest'
import { table, type Chair, type TableOptions } from './room-kit'

// What goes wrong in a real evening with the axe game: the host leaves while the golem kneels or is in the air, somebody
// comes into the middle of it, somebody never moves, a tab is hidden, and a changed browser says things that are not so.

/** A table remembers a build by the text of its change, so the params have to stand in it. */
const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>
const of = (c: Chair) => c.ctx as any
const golem = (c: Chair) => of(c).mobs.list.find((m: any) => m.kind === 'golem') as any
const gems = (c: Chair) => golem(c).data.golem.gems.map((g: any) => g.i).join()
const raid = (o: Partial<TableOptions> = {}, more: Record<string, unknown> = {}) => table('slasher', { kind: 'team', manifest: params({ startArena: 3, winters: 1, ...more }), seed: 4, wire: { ping: 150, loss: 0.03 }, ...o })

describe('the host leaves in the middle of the golem', () => {
  const moments: [string, (m: any) => boolean, number?][] = [
    ['while it kneels', (m) => m.data.kneeling],
    ['while a broken crystal grows back', (m) => m.data.mend > m.age],
    ['while it is in the air', (m) => m.data.phase === 3 && m.data.air > 0 && !m.grounded, 2],
    ['while all its crystals are gone', (m) => m.data.regrow > m.age && !m.data.kneeling],
  ]
  test.each(moments)('%s', async (_, now, longer = 1) => {
    // Good players stay close, and then it seldom has a reason to leap. So there it lives longer and stands further away.
    const t = await raid({}, { golemHealth: 1500 * longer }), all = await t.match(3) as Chair[], host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
    await t.run(2000)
    const middle = golem(host).position.clone()
    for (let i = 0; i < 1500 && golem(host) && !now(golem(host)); i++) {
      await t.run(100)
      const m = golem(host)
      if (longer > 1 && m?.data.phase === 3 && m.age > m.data.busy && m.target && m.distance() < 6) { const p = m.target.position, a = Math.atan2(middle.x - p.x, middle.z - p.z); m.position.set(p.x + Math.sin(a) * 9, m.position.y, p.z + Math.cos(a) * 9) }
    }
    expect(now(golem(host)), 'this moment never came').toBe(true)
    host.close()
    await t.run(4000)
    expect(rest.filter((c) => c.host)).toHaveLength(1)
    const before = golem(rest[0]!).health
    let apart = 0, other = 0
    for (let i = 0; i < 200 && !rest[0]!.overs.length; i++) {
      await t.run(1000)
      const [a, b] = rest.map(golem)
      if (!a || !b || a.dead || b.dead) continue
      if (Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 2.5) apart++
      if (gems(rest[0]!) !== gems(rest[1]!)) other++
    }
    expect(rest[0]!.overs, `it stands there for ever with ${Math.round(before)}`).toHaveLength(1)
    // A crystal breaks a tenth of a second earlier on one screen than on the other, that is all.
    expect(apart).toBeLessThan(4); expect(other).toBeLessThan(5)
    expect(rest.flatMap((c) => c.errors)).toEqual([]); t.close()
  }, 240_000)
})

test('whoever comes into the middle of the fight sees the same crystals, broken ones too', async () => {
  const t = await raid(), all = await t.match(2) as Chair[]
  await t.run(2000)
  for (let i = 0; i < 1500 && !(golem(all[0]!).data.mend > golem(all[0]!).age + 5); i++) await t.run(100)
  const late = await t.sit() as Chair
  for (let i = 0; i < 40 && !(of(late).room.playing && golem(late)?.data.phase); i++) await t.run(100)
  let other = 0
  for (let i = 0; i < 30; i++) { await t.run(500); if (golem(late) && !golem(late).dead && !golem(all[0]!).dead && (gems(late) !== gems(all[0]!) || golem(late).data.phase !== golem(all[0]!).data.phase)) other++ }
  expect(other).toBeLessThan(4); expect(t.errors()).toEqual([]); t.close()
}, 240_000)

test('somebody who never moves holds up nobody, also when he is the host', async () => {
  for (const idle of [0, 1]) {
    const t = await table('slasher', { kind: 'team', manifest: params({ winters: 1 }), seed: 2, wire: { ping: 100 } }), all = await t.match(2, (i: number) => ({ bot: i !== idle })) as Chair[]
    let clear = 0; const m0 = of(all[1 - idle]!).moment
    of(all[1 - idle]!).moment = (k: string, ...a: any[]) => { if (k === 'court-cleared' || k === 'golem-beaten') clear++; return m0(k, ...a) }
    for (let i = 0; i < 240 && !all[0]!.overs.length; i++) await t.run(1000)
    expect(clear, `person ${idle} does nothing`).toBeGreaterThan(1); expect(t.errors()).toEqual([]); t.close()
  }
}, 240_000)

test('a changed browser cannot fell the golem with one word, nor keep it on its knees', async () => {
  const t = await raid({ wire: { ping: 100 } }, { bandSeats: 1, playerHealth: 300, enemyDamage: 0.1 }), all = await t.match(2, { bot: false }) as Chair[], host = all.find((c) => c.host)!, liar = all.find((c) => !c.host)!
  await t.run(6000)
  const m = golem(host), full = m.health
  // In its own name, in the name of the host and in nobody's.
  for (const by of [liar.room.me.n, host.room.me.n, null]) golem(liar).hurt(1e6, { from: m.position, crit: true, by, cause: 'axe-r-g0' })
  await t.run(1000)
  expect(m.dead).toBe(false); expect(full - m.health).toBeGreaterThan(0); expect(full - m.health).toBeLessThan(full * 0.35)
  let knees = 0
  for (let i = 0; i < 300; i++) { liar.room.send('parry', golem(liar), { brief: true }); await t.run(100); if (m.data.kneeling) knees++ }
  // It can be turned when it sweeps, and only then.
  expect(knees / 300).toBeLessThan(0.5); expect(t.errors()).toEqual([]); t.close()
}, 240_000)

test('against each other nobody is struck from the other side before the first picture of him is there', async () => {
  for (const seed of [2, 3]) {
    const t = await table('slasher', { kind: 'last', seed, wire: { ping: 150, loss: 0.03 } }), all = await t.match(4) as Chair[], early: number[] = []
    for (const c of all) { const p = of(c).player, hurt = p.hurt; p.hurt = function (a: number, o: any) { const was = p.health, r = hurt.call(p, a, o); if (p.health < was && of(c).time.now < 1) early.push(p.health); return r } }
    await t.run(1200)
    expect(early).toEqual([]); t.close()
  }
}, 120_000)

test('friends who are too slow for the crystals get more time with every try', async () => {
  const t = await raid({ wire: { ping: 50 } }, { bandSeats: 1, playerHealth: 300, enemyDamage: 0.1 }), all = await t.match(2, { bot: false }) as Chair[], host = all.find((c) => c.host)!, had: number[] = []
  await t.run(2000)
  const m = golem(host)
  for (let n = 0; n < 3; n++) {
    for (let i = 0; i < 400 && !(m.data.golem.gems.length > 1 && !m.data.mend); i++) await t.run(100)
    // One person breaks one and leaves the other one alone.
    const { i } = m.data.golem.gems[0]
    for (let k = 0; k < 30 && !m.data.mend; k++) { m.hurt(60, { from: m.position, crit: true, cause: `cut-g${i}` }); await t.run(100) }
    had.push(Math.round(m.data.mend - m.age))
  }
  expect(had[1]).toBeGreaterThan(had[0]!); expect(had[2]).toBeGreaterThan(had[1]!); t.close()
}, 240_000)

test('blows do not push somebody away from the friend he is helping up', async () => {
  const t = await table('slasher', { kind: 'team', most: 2, manifest: params({ playerHealth: 300, enemyDamage: 0.1 }), seed: 3, wire: { ping: 100 } } as Partial<TableOptions>), [a, b] = await t.match(2, { bot: false }) as [Chair, Chair], me = of(a).player, him = of(b).player
  await t.run(1500)
  him.hurt(9999, { always: true }); await t.run(500)
  me.teleport({ x: him.position.x + 1, y: 0.02, z: him.position.z }, 0)
  const { x, z } = him.position; let far = 0
  of(a).input.state('interact').keys = 1
  for (let i = 0; i < 12 && him.dead; i++) { await t.run(250); me.hurt(2, { from: { x: x - 1, z }, knock: 4 }); far = Math.max(far, Math.hypot(me.position.x - x, me.position.z - z)) }
  expect(him.dead, `he still lies there, the other one was pushed ${far.toFixed(1)} m away`).toBe(false)
  expect(t.errors()).toEqual([]); t.close()
}, 120_000)

test('the host looks at another tab for ten seconds in the middle of the golem: the fight goes on, and he finds his way back', async () => {
  const t = await raid({ seed: 5 }, { golemHealth: 3000 }), all = await t.match(3) as Chair[], host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
  await t.run(4000)
  const before = golem(rest[0]!).health
  host.hide(true); await t.run(10_000)
  expect(all.filter((c) => c.host)).toHaveLength(1); expect(golem(rest[0]!)?.dead === false ? golem(rest[0]!).health : 0, 'nothing happened while he was away').toBeLessThan(before)
  host.hide(false); await t.run(3000)
  let other = 0, looks = 0
  for (let i = 0; i < 200 && !rest[0]!.overs.length; i++) {
    await t.run(1000)
    const [a, b] = [host, rest[0]!].map(golem)
    if (!a || !b || a.dead || b.dead) continue
    looks++; if (gems(host) !== gems(rest[0]!) || Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z) > 2.5) other++
  }
  expect(rest[0]!.overs).toHaveLength(1); expect(looks).toBeGreaterThan(10); expect(other, `of ${looks} looks`).toBeLessThan(5)
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)
