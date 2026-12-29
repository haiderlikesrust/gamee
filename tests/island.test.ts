import { describe, expect, test } from 'vitest'
import { KNOWN, settle, type MatchDraft, type MatchFormat } from '../src/lib/match'
import { alone, build, table, trace, type Chair, type SitOptions, type TableOptions } from './room-kit'

// The island without a picture: a whole match alone against 23 computers, that it comes out the same twice, and matches
// of people on the real rooms program: everybody by himself, pairs, squads, somebody who leaves.

const of = (c: Chair) => c.ctx as any, me = (c: Chair) => of(c).player, room = (c: Chair) => of(c).room
const make = (d: MatchDraft): MatchFormat => settle({ id: 'own', name: 'Own', ...d }, 24).format
const params = (p: Record<string, unknown>) => new Function('m', `return { ...m, params: { ...m.params, ...${JSON.stringify(p)} } }`) as NonNullable<TableOptions['manifest']>
const play = (f: MatchFormat, n: number, o: TableOptions = {}, s: (i: number) => SitOptions = () => ({ wire: { ping: 60 } })) => table('royale', { formats: [f], seed: 5, ...o }).then(async (t) => ({ t, all: await t.match(n, s) }))

describe('alone', () => {
  test('23 computers jump, search, fight and go with the ring until one is left, and the same run comes out the same', async () => {
    const built = await build('royale'), runs: string[] = []
    for (let n = 0; n < 2; n++) {
      const g = await alone(built, { seed: 4, bot: true }), c = g.ctx as any
      await g.run(1500)
      expect(c.run.active).toBe(true); expect(c.room.together).toBe(false)
      expect(c.room.seats).toHaveLength(24); expect(c.room.seats.filter((s: any) => !s.me).every((s: any) => s.bot && /computer/i.test(s.name))).toBe(true)
      expect(g.page.text()).toMatch(/23 computers/)
      const all: string[] = []
      for (let i = 0; i < 200 && c.run.active; i++) { await g.run(2000); all.push(trace(c)) }
      expect(c.run.active, 'the match had no end').toBe(false); expect(g.errors).toEqual([])
      if (process.env.SHOW) console.log(`${all.length * 2} s, score ${c.run.score}, ${c.room.seats.filter((s: any) => !s.out).length} left`)
      runs.push(all.join('\n') + c.run.score); g.page.close()
    }
    expect(runs[1]).toBe(runs[0])
  }, 600_000)
})

describe('where one comes down', () => {
  const NONE = params({ rivals: 5 })
  /** Lets go of him above a place, and says how high over the land he stands then. */
  const falls = async (g: Awaited<ReturnType<typeof alone>>, x: number, y: number, z: number) => {
    const c = g.ctx as any, p = c.player; p.position.set(x, y, z); p.velocity.set(0, 0, 0); p.grounded = false
    for (let i = 0; i < 30 && !p.grounded; i++) { p.safe = 9; await g.run(250) }
    expect(p.grounded, `never came down at ${x}, ${z}`).toBe(true)
    return p.position.y - Math.max(0, c.physics.fieldAt(p.position.x, p.position.z))
  }
  test('every roof carries, the sea lets everybody out again, and crates come down under the open sky', async () => {
    const g = await alone(await build('royale', { manifest: NONE as never }), { seed: 2, bot: false }), c = g.ctx as any; g.play(); await g.run(2000)
    // The aircraft carries him until it has crossed the island.
    await g.run(13_000); expect(c.run.active).toBe(true); expect(await falls(g, -92, 20, 60)).toBeLessThan(0.3)
    // A hall, a farm house, a block beside and on the stair hut of its roof, the tower with the bell.
    for (const [x, z, low, high] of [[58, 130, 6.8, 7.6], [24, 146, 4.8, 5.6], [148.6, 39.8, 6, 7], [146, 38, 8.4, 9], [-86, 23, 15, 19]] as const) { const y = await falls(g, x + 0.3, 40, z + 0.2); expect(y, `roof at ${x}, ${z}`).toBeGreaterThan(low); expect(y, `roof at ${x}, ${z}`).toBeLessThan(high) }
    // Looked at before one of them has come down: a crate on the ground is solid itself.
    const crates: any[] = []; c.scene.traverse((o: any) => { if (o.name === 'supply-crate') crates.push(o) }); expect(crates.length).toBeGreaterThan(0)
    for (const { position: q } of crates) expect(c.physics.groundAt(q.x, q.z, 90)).toBeLessThan(Math.max(0, c.physics.fieldAt(q.x, q.z)) + 0.7)
    // Out into the sea and back: no deeper than the shoulders, and on dry land again.
    const p = c.player, own = Object.getPrototypeOf(p).step; let on = 0; p.step = function (dt: number) { c.input.move.set(0, on); return own.call(p, dt) }
    await falls(g, 224, 4, 10); p.yaw = Math.PI / 2; on = 1; let low = 0; for (let i = 0; i < 24; i++) { p.safe = 9; await g.run(500); low = Math.min(low, p.position.y) }
    expect(low).toBeLessThan(-0.6); expect(low).toBeGreaterThan(-1.9); p.yaw = -Math.PI / 2; for (let i = 0; i < 50 && p.position.y < 1; i++) { p.safe = 9; await g.run(500) } expect(p.position.y).toBeGreaterThan(0.9)
    // Whoever jumps off the pier into the deep water beside the ship floats, no deeper than the shoulders, and gets out as well.
    for (const [x, z] of [[224, 10], [222, 33], [232, 45]] as const) { on = 0; await falls(g, x, 4, z); expect(c.physics.fieldAt(x, z)).toBeLessThan(-1.9); expect(p.position.y).toBeGreaterThan(-1.9); p.yaw = -Math.PI / 2; on = 1; for (let i = 0; i < 60 && p.position.y < 0.9; i++) { p.safe = 9; await g.run(500) } expect(p.position.y, `still in the sea from ${x}, ${z}`).toBeGreaterThan(0.85) }
    expect(g.errors).toEqual([]); g.page.close()
  }, 240_000)
  test('the picture comes from behind him into his eyes and never through a wall or a floor, also when he runs into the house at once', async () => {
    const built = await build('royale'), at = { layers: ['world', 'prop'] }
    // Beside the house on Signal Hill and through its door, then past its corner, and between two houses of the village.
    for (const [x, z, tx, tz] of [[12, -14, 13, -16], [12, -14, 13, -20], [19.1, -14.4, 12, -20], [-108, 29.2, -108, 20]] as const) {
      const through: string[] = []; let was: any = null, steps = 0, still = 0
      const g = await alone(built, { seed: 5, bot: false, sees: (c: any) => {
        const p = c.player, cam = c.camera.position; if (!p) return
        // On the ground, and the picture is on its way or has just arrived.
        if (!Object.hasOwn(p, 'step') && was && still < 20) {
          if (!Object.hasOwn(p, 'frame')) still++
          const d = cam.clone().sub(was), l = d.length(); steps++
          if (l > 0.01) { const h = c.physics.raycast(was, d.divideScalar(l), l, at); if (h) through.push(`${h.collider.tag} on a step of ${l.toFixed(2)} m`) }
          if (c.physics.overlap(cam.clone(), 0.03, at.layers).some((q: any) => q.solid && q.kind !== 'field')) through.push('stands in something')
        }
        was = cam.clone()
      } }), c = g.ctx as any; g.play(); for (let i = 0; i < 40 && !c.player; i++) await g.run(250)
      const p = c.player; let over = false
      for (let i = 0; i < 1500 && still < 20; i++) {
        p.safe = 9
        if (!Object.hasOwn(p, 'step')) { p.yaw = Math.atan2(tx - p.position.x, tz - p.position.z); g.page.key('KeyW'); g.page.key('ShiftLeft') }
        else if (over || p.position.y < 100) { if (!over) p.position.y = c.physics.groundAt(x, z, 90) + 40; over = true; p.position.x = x; p.position.z = z; p.yaw = Math.atan2(tx - x, tz - z) }
        else if (c.time.now > 4) g.page.key('Space', i % 2 === 0)
        await g.run(17)
      }
      expect(steps, 'never came down').toBeGreaterThan(20); expect(through, `from ${x}, ${z}`).toEqual([]); expect(g.errors).toEqual([]); g.page.close()
    }
  }, 240_000)
})

describe('together', () => {
  /** The match is over as soon as people of one side only are left. So whoever is named here lives on for that long. */
  const keep = async (t: Awaited<ReturnType<typeof table>>, who: Chair[], ms: number) => { for (let i = 0; i < ms / 100; i++) { for (const c of who) if (me(c).grounded && !room(c).me.out) { me(c).safe = 5; me(c).health = me(c).maxHealth } await t.run(100) } }
  test('two people and 18 computers: all come from one aircraft, see the same computers, and the last one standing is the same on both screens', async () => {
    const t = await table('royale', { kind: 'last', seed: 8, minutes: 5 }), all = await t.match(2, () => ({ wire: { ping: 60 } })), [a, b] = all as [Chair, Chair]
    expect(room(a).seats).toHaveLength(20)
    // Everybody sits in the same aircraft at the same moment.
    const from = me(a).position, to = me(b).position
    expect(Math.hypot(from.x - to.x, from.z - to.z)).toBeLessThan(40)
    expect(from.y).toBeGreaterThan(80)
    let least = 20, seen = 0, apart = 0
    const left = (c: Chair) => room(c).seats.filter((s: any) => !s.out).length as number
    // Six are left after two to three and a half minutes, that hangs on the dice. The match lasts five.
    for (let i = 0; i < 135 && !all.some((c) => c.overs.length); i++) {
      await keep(t, all, 2000)
      least = Math.min(least, left(a)); seen = Math.max(seen, Math.abs(left(a) - left(b))); if (JSON.stringify(room(a).zone?.next) !== JSON.stringify(room(b).zone?.next)) apart++
      if (least < 7) break
    }
    if (process.env.SHOW) process.stderr.write(`down to ${least} at ${Math.round(room(a).clock())} s, ${seen} apart at most, ring ${apart} times different\n`)
    expect(all.map((c) => c.overs.length)).toEqual([0, 0])
    expect(least).toBeLessThan(7); expect(seen).toBeLessThanOrEqual(1); expect(apart).toBeLessThanOrEqual(1)
    // One of the two falls: the other one has won.
    for (let i = 0; i < 60 && !room(b).me.out; i++) { me(b).safe = 0; me(b).hurt(60, { from: me(a).position, by: a.seat }); await t.run(200) }
    expect(await t.until(() => all.every((c) => c.overs.length === 1), 8000)).toBe(true); await t.until(() => all.every((c) => /Next match in/.test(c.page!.text())), 5000)
    expect(a.page!.text()).toMatch(/You won.*Not beaten/); expect(b.page!.text()).toMatch(/(You are out|beat you).*Place 2/)
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)

  test('two reach for the same gun in the same moment: one has it, and all four screens say who. The crate lies at the same place for everybody', async () => {
    const t = await table('royale', { kind: 'last', seed: 21, minutes: 4 }), all = await t.match(4, (i) => ({ bot: false, wire: { ping: 30 + i * 45 } })), [a, b] = all as [Chair, Chair]
    const heard = all.map(() => [] as string[]); all.forEach((c, i) => { for (const n of ['take', 'lay']) (room(c) as any).names.get(n).push((d: any, who: any) => heard[i]!.push(`${n} ${who.n} ${JSON.stringify(d)}`)) })
    await t.run(15_000)
    const put = (c: Chair, x: number, z: number) => { const p = me(c); p.position.set(x, of(c).physics.fieldAt(x, z) + 0.4, z); p.velocity.set(0, 0, 0) }
    all.forEach((c, i) => put(c, -92 + i * 2, 36)); expect(await t.until(() => all.every((c) => me(c).grounded), 20_000)).toBe(true); await t.run(1000)
    const won = [0, 0]; let laid = 0
    for (const [x, z] of [[-30, 70], [-20, 100], [60, 90], [100, 60], [-40, 130], [90, 120]] as const) {
      all.forEach((c, i) => put(c, x + (i > 1 ? 14 + i : 5 * (i ? 1 : -1)), z)); await t.run(800); for (const c of all) me(c).safe = 5
      const kind = laid % 2 ? 'smg' : 'rifle', y = of(a).physics.fieldAt(x, z), from = heard[0]!.length
      room(all[3]!).send('lay', [[kind, 2, 30, 60, x, y, z]]); expect(await t.until(() => heard.every((l) => l.slice(from).some((s) => s.startsWith('lay') && s.includes(kind))), 3000)).toBe(true); laid++
      // Both step onto it between two pictures.
      put(a, x - 0.4, z); put(b, x + 0.4, z); await t.run(900); put(a, -92, 36); put(b, -88, 36); await t.run(700)
      const takes = heard[0]!.slice(from).filter((s) => s.startsWith(`take ${a.seat} `) || s.startsWith(`take ${b.seat} `)), first = Number(takes[0]?.split(' ')[1])
      expect(takes.length, 'nobody asked for it').toBeGreaterThan(0); won[first === a.seat ? 0 : 1]!++
      // Whoever came second has no gun of this kind from it, on nobody's screen.
      const late = first === a.seat ? b : a; if (laid === 1) for (const c of all) { const s = room(c).seats.find((q: any) => q.n === late.seat); expect(room(c).nameOf(s.player), `on the screen of ${c.seat}`).not.toBe(kind) }
    }
    expect(won[0]! + won[1]!).toBe(6)
    // The crates: where they are while they fall and where they lie, on every screen, also for one whose line was cut.
    const crates = (c: Chair) => { const l: any[] = []; of(c).scene.traverse((o: any) => { if (o.name === 'supply-crate') l.push(o) }); return l.map((o) => ({ up: o.visible, at: [o.position.x, o.position.y, o.position.z, o.rotation.y].map((v) => Math.round(v * 100) / 100) })) }
    all[2]!.cut(3000); let seen = 0, apart = 0
    for (let i = 0; i < 130 && all.every((c) => !c.overs.length); i++) {
      await keep(t, all, 1000); const l = all.map(crates); if (!l[0]!.some((q) => q.up)) continue
      seen++; for (const q of l.slice(1)) q.forEach((k, n) => { if (k.up && l[0]![n]!.up) apart = Math.max(apart, Math.abs(k.at[1]! - l[0]![n]!.at[1]!)); expect([k.at[0], k.at[2]]).toEqual([l[0]![n]!.at[0], l[0]![n]!.at[2]]) })
      if (seen > 30) break
    }
    expect(seen).toBeGreaterThan(30); expect(apart).toBeLessThan(3)
    const end = all.map(crates), lying = end[0]!.findIndex((q, n) => q.up && end.every((l) => l[n]!.at[1] === q.at[1])); expect(lying).toBeGreaterThanOrEqual(0); for (const l of end) expect(l[lying]!.at).toEqual(end[0]![lying]!.at)
    // Nobody has heard the takes in another order.
    await t.run(1500); const least = Math.min(...heard.map((l) => l.length)); expect(least).toBeGreaterThan(20); for (const l of heard) expect(l.slice(0, least)).toEqual(heard[0]!.slice(0, least)); expect(Math.max(...heard.map((l) => l.length)) - least).toBeLessThan(6)
    if (process.env.SHOW) process.stderr.write(`${won} won, ${least} things taken or laid, crates ${apart} m apart while they fall\n`)
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)

  test('people who sit there and do nothing leave the aircraft together and still come down beside each other', async () => {
    const t = await table('royale', { kind: 'last', seed: 5, minutes: 3 }), all = await t.match(4, { bot: false, wire: { ping: 60 } }) as Chair[]
    const at = (c: Chair) => of(c).player.position as { x: number; y: number; z: number }
    expect(await t.until(() => all.every((c) => of(c).player.grounded), 90_000)).toBe(true); await t.run(1000)
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) expect(Math.hypot(at(a).x - at(b).x, at(a).z - at(b).z), `${a.seat} and ${b.seat}`).toBeGreaterThan(1.2)
    expect(t.errors()).toEqual([]); t.close()
  }, 300_000)

  test('whoever loads the page again is out: nobody goes on falling for him, he sees the island over the shoulder of somebody, and when the host goes the computers stay on the land', async () => {
    const t = await table('royale', { kind: 'last', seed: 6, minutes: 3 }), all = await t.match(4, (i) => ({ wire: { ping: [50, 100, 150, 150][i]!, loss: 0.03 } })) as Chair[], host = all.find((x) => x.host)!, c = all.find((x) => !x.host)!, rest = all.filter((x) => x !== host)
    const land = (x: Chair) => room(x).seats.filter((s: any) => s.bot && !s.out && s.player).map((s: any) => Math.hypot(s.player.position.x, s.player.position.z)) as number[]
    await keep(t, all, 40_000); c.reload(); expect(await t.until(() => c.ready && room(c).playing, 20_000)).toBe(true); await keep(t, all.filter((x) => x !== c), 4000)
    expect(all.map((x) => room(x).seats.find((s: any) => s.n === c.seat).out)).toEqual([true, true, true, true])
    expect(room(c).watched?.n).toBeGreaterThanOrEqual(0); expect(Math.hypot(of(c).camera.position.x, of(c).camera.position.z)).toBeLessThan(300); expect(c.page!.text()).not.toMatch(/\d{4} m/)
    expect(Object.values((c.made!.game as any).endRun()).join(' ')).not.toMatch(/NaN|undefined/)
    // He may be the next one who thinks for the computers.
    expect(Math.max(...land(host))).toBeLessThan(300); const were = land(host).length; host.leave(); await keep(t, rest.filter((x) => x !== c), 8000)
    for (const x of rest) { expect(Math.max(...land(x)), `on the screen of ${x.seat}`).toBeLessThan(300); expect(land(x).length).toBeGreaterThan(were - 6) }
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)

  test('squads of four: friends stand on one side, cannot hurt each other, fight on when the host has gone, and one squad wins', async () => {
    const f = make({ ...KNOWN.squads, people: { least: 2, most: 24 }, fill: 24, time: { minutes: 5, up: 'best' } }), { t, all } = await play(f, 3, { seed: 11 }, (i) => ({ wire: { ping: 60 }, ...(i < 2 && { party: 'party-0001' }) })), [a, b, c] = all as [Chair, Chair, Chair]
    const sides = room(a).seats.map((s: any) => s.side) as number[]
    // The program lets twelve computers in and spreads people and computers over the sides.
    expect(sides).toHaveLength(15); expect([0, 1, 2, 3, 4, 5].every((n) => { const l = sides.filter((s) => s === n).length; return l === 2 || l === 3 })).toBe(true)
    expect(room(a).me.side).toBe(room(b).me.side); expect(room(a).me.side).not.toBe(room(c).me.side)
    expect(await t.until(() => Boolean(room(a).seats.find((s: any) => s.n === b.seat).player), 5000)).toBe(true); expect(room(a).seats.find((s: any) => s.n === b.seat).player.foe).toBeNull()
    await keep(t, all, 60_000)
    const host = all.find((x) => x.host)!, rest = all.filter((x) => x !== host)
    const stood = room(host).seats.filter((s: any) => s.bot && !s.out).map((s: any) => ({ n: s.n as number, x: s.player.position.x as number, z: s.player.position.z as number }))
    host.leave(); await keep(t, rest, 5000)
    expect(rest.filter((x) => x.host)).toHaveLength(1)
    // The computers go on from where they stood. They used to be put back into the aircraft, which was far out over the sea by then.
    expect(stood.length).toBeGreaterThan(2)
    for (const c of rest) for (const { n, x, z } of stood) { const s = room(c).seats.find((q: any) => q.n === n); if (!s.out) expect(Math.hypot(s.player.position.x - x, s.player.position.z - z), `computer ${n} on the screen of ${c.seat}`).toBeLessThan(45) }
    const was = room(rest[0]!).seats.filter((s: any) => !s.out).length
    expect(was).toBeGreaterThan(4)
    expect(await t.until(() => rest.every((x) => x.overs.length === 1), 400_000)).toBe(true)
    // The card is there before the next match begins: one side has won and the other one has not.
    expect(await t.until(() => rest.every((x) => /Your side won|You won|You are out|Your side is out|Place \d/.test(x.page!.text())), 5000)).toBe(true)
    expect(rest.filter((x) => /Your side won|You won/.test(x.page!.text()))).toHaveLength(1)
    expect(t.errors()).toEqual([]); t.close()
  }, 600_000)
})
