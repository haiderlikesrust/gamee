import { appendFileSync, readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { SharedBall } from '../games/engine/ball'
import { goalsFormat } from './ball-games'
import { alone, build, table, trace, type Chair } from './room-kit'

// Ten people who play football: a whole cup alone, and matches of two to ten people with lines like people have them.

interface Body { side: number; i: number; x: number; z: number; vx: number; vz: number; doing: string; down: boolean; keeper: boolean }
interface State { ball: SharedBall; figs: Body[][]; all: Body[]; mine(f: Body): boolean; arena: { HW: number; HL: number; GW: number; GD: number }; me: { fig: Body | null; who: number } }
const state = (ctx: Chair['ctx']) => (ctx.player as unknown as { g: State } | null)?.g
const of = (c: Chair) => state(c.ctx)!
const goals = (c: Chair) => of(c).ball.score!.list.map((g) => `${g.side}`).join('')
const note = (...a: unknown[]) => { if (process.env.MEASURE) appendFileSync(process.env.MEASURE, `${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`) }
const part = (l: readonly number[], q: number) => (l.length ? l.toSorted((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * q))]! : 0)
const params = (p: Record<string, number>) => ({ manifest: (m: Record<string, unknown>) => ({ ...m, params: { ...(m.params as object), ...p } }) })
const side = (n: number, minutes = 2) => ({ ...goalsFormat(n), time: { minutes, up: 'best' } }) as never

describe('alone', () => {
  // The second time with fewer pictures a second: what is drawn may not decide anything. So this compares the dice, the
  // ball and where everybody stands at the end, and not the pictures.
  test('a cup comes out the same twice and ends with a result', async () => {
    const built = await build('football', params({ matches: 2, halfMinutes: 0.5 })), out: string[] = []
    for (const fps of [60, 25]) {
      const g = await alone(built, { seed: 4, fps }), { ctx } = g
      expect(await g.run(1500)).toBeUndefined()
      for (let i = 0; i < 4000 && !g.said.some((m) => m.t === 'runEnd'); i++) await g.run(100)
      const end = g.said.find((m) => m.t === 'runEnd')
      expect(g.errors).toEqual([]); expect(end, 'the run ends').toBeTruthy()
      const { seal } = end as unknown as { seal: { steps: number } }; out.push(JSON.stringify([ctx.run.score, seal.steps, (ctx.rng as unknown as { s: number }).s, ...state(ctx)!.ball.position.toArray(), ...state(ctx)!.all.flatMap((f) => [f.x, f.z, f.vx, f.vz])])); if (fps === 60) note('alone', trace(ctx), end)
    }
    expect(out[0]).toBe(out[1])
  }, 240_000)

  test('nobody is stuck, nobody leaves the pitch, the ball is played all the time, and both sides shoot', async () => {
    const g = await alone(await build('football', params({ matches: 1, halfMinutes: 2, rivalSkill: 0.5 })), { seed: 2 }), { ctx } = g, at = new Map<Body, { x: number; z: number; still: number }>()
    for (let i = 0; i < 80 && !state(ctx); i++) await g.run(100)
    const s = state(ctx)!, { arena } = s, seen = new Set<string>(), shots = [0, 0]
    let worst = 0, touches = 0, last = -1, rest = 0, most = 0, far = 0, looks = 0, was = { x: 0, z: 0 }
    for (let i = 0; i < 4000 && ctx.run.active; i++) {
      await g.run(100)
      const b = s.ball, p = b.position, t = b.line.touches.at(-1), live = b.score!.phase === 'play' && !b.held
      if (t && t.k !== last) { last = t.k; touches++ }
      expect(Math.abs(p.x)).toBeLessThan(arena.HW + 0.1); expect(Math.abs(p.z)).toBeLessThan(arena.HL + arena.GD + 0.1); expect(p.y).toBeLessThan(14); expect(p.y).toBeGreaterThan(0)
      if (live) { looks++; if (Math.hypot(p.x - was.x, p.z - was.z) > 1) { was = { x: p.x, z: p.z }; rest = 0 } else most = Math.max(most, ++rest) } else rest = 0
      if (s.me.fig && live) far = Math.max(far, Math.hypot(ctx.player!.position.x - s.me.fig.x, ctx.player!.position.z - s.me.fig.z))
      for (const f of s.all) {
        expect([f.x, f.z, f.vx, f.vz].every(Number.isFinite)).toBe(true); expect(Math.abs(f.x)).toBeLessThan(arena.HW + 0.01); expect(Math.abs(f.z)).toBeLessThan(arena.HL + 0.01); expect(Math.hypot(f.vx, f.vz)).toBeLessThan(11)
        if (!seen.has(`${f.side}${f.i}${f.doing}`) && ['shot', 'volley', 'header'].includes(f.doing)) shots[f.side]!++
        seen.add(f.doing); const w = at.get(f) ?? { x: f.x, z: f.z, still: 0 }
        if (!live || f.keeper || Math.hypot(w.x - f.x, w.z - f.z) > 0.7) { w.x = f.x; w.z = f.z; w.still = 0 } else worst = Math.max(worst, ++w.still)
        at.set(f, w)
      }
    }
    note('stood at most', worst / 10, 'ball rested', most / 10, 'touches', touches, 'score', s.ball.score!.of(0), s.ball.score!.of(1), 'acts', [...seen], 'steps', looks)
    expect(worst).toBeLessThan(90); expect(most).toBeLessThan(60); expect(touches).toBeGreaterThan(300); expect(far).toBeLessThan(0.6)
    for (const act of ['pass', 'touch', 'trap', 'shot', 'tackle', 'dive']) expect([...seen], act).toContain(act)
    expect(shots[0]).toBeGreaterThan(0); expect(shots[1]).toBeGreaterThan(0)
    expect(g.errors).toEqual([])
  }, 240_000)

  test('what was bought is worn and used: legs, a harder shot, breath, and one more try', async () => {
    const items = [{ id: 'a', effect: { key: 'speed', value: 1.1 } }, { id: 'b', effect: { key: 'damage', value: 1.15 } }, { id: 'c', effect: { key: 'health', value: 30 } }].map((x) => ({ ...x, name: x.id, blurb: '', price: 1, kind: 'permanent', max: 1 })) as never
    const g = await alone(await build('football', params({ matches: 1, halfMinutes: 0.5 })), { seed: 3, items, player: { balance: 0, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: [], badges: [], inventory: { a: 1, b: 1, c: 1 } } as never })
    for (let i = 0; i < 80 && !state(g.ctx); i++) await g.run(100)
    const me = g.ctx.player as unknown as { pace: number; hard: number; lung: number }
    expect(me.pace).toBeCloseTo(1.1); expect(me.hard).toBeCloseTo(1.15); expect(me.lung).toBeGreaterThan(1); expect(g.errors).toEqual([])
  }, 60_000)
})

describe.each([{ ping: 50, size: 1, people: 2 }, { ping: 150, size: 1, people: 2 }, { ping: 100, size: 2, people: 4 }, { ping: 60, size: 5, people: 10 }])('$people people at $ping ms, $size a side', ({ ping, size, people }) => {
  test('the same ball, the same figures, the same goals and the same end on every screen', async () => {
    const t = await table('football', { seed: 5, wire: { ping, jitter: 0.2 }, formats: [side(size, 1)] }), all = await t.match(people), ball: number[] = [], figs: number[] = []
    // Everybody stands in the same place on both screens from the first moment on. The check of a build asks for it.
    for (const c of all) c.prove(); await t.run(200); expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
    let twice = 0, looks = 0
    // Ten browsers in one program are slow. Their match is looked at for half a minute, the others are played to the end.
    const whole = people < 10
    for (let i = 0; i < (whole ? 1600 : 340) && !all.every((c) => c.results.length); i++) {
      await t.run(100)
      const [a, b] = all.map((c) => (c.made && c.results.length === 0 ? of(c) : null)); if (!a || !b || a.ball.held || b.ball.held) continue
      ball.push(a.ball.position.distanceTo(b.ball.position)); looks++
      a.all.forEach((f, k) => { const o = b.all[k]!; figs.push(Math.hypot(f.x - o.x, f.z - o.z)); if (all.filter((c) => c.made && of(c).mine(of(c).all[k]!)).length > 1) twice++ })
    }
    note(ping, size, 'ball apart', part(ball, 0.5).toFixed(3), part(ball, 0.9).toFixed(2), part(ball, 0.99).toFixed(2), 'figures', part(figs, 0.5).toFixed(2), part(figs, 0.9).toFixed(2), 'steered twice', twice, 'of', looks * 10, 'goals', goals(all[0]!), 'bytes', all[0]!.up.most, all[0]!.down.most)
    if (whole) {
      expect(await t.until(() => all.every((c) => c.results.length > 0), 180_000)).toBe(true)
      expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
    } else expect(looks).toBeGreaterThan(200)
    expect(new Set(all.map(goals)).size).toBe(1)
    expect(part(ball, 0.5)).toBeLessThan(ping > 100 ? 0.4 : 0.1); expect(part(ball, 0.9)).toBeLessThan(ping > 100 ? 1.8 : 1); expect(part(figs, 0.9)).toBeLessThan(0.9); expect(twice).toBeLessThan(looks * 10 * 0.03)
    expect(all.every((c) => of(c).ball.seen.refused < 12)).toBe(true)
    expect(t.errors()).toEqual([])
    t.close()
  }, 300_000)
})

// One man in front of one keeper. The same shot over and over may not be the way to win, and no place may be hopeless.
test('no shot always goes in, and a keeper learns what somebody always does', async () => {
  type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
  const g = await alone(await build('football', params({ matches: 1, halfMinutes: 5 })), { seed: 3 }); (g.game as Any).bot = () => {}
  for (let i = 0; i < 60 && !state(g.ctx); i++) await g.run(100)
  const w = state(g.ctx) as Any, f = w.figs[0][4], k = w.figs[1][0], { ball } = w; await g.run(2500)
  w.people.frame = () => {}; w.feel.update = () => {}; w.replay.frame = () => {}; w.tune.keepers[1] = 0.6; w.brains.think = w.brains.step = w.control.step = () => {}
  Object.defineProperty(ball.score, 'taker', { value: () => null, configurable: true })
  const row = async (x: number, far: number, power: number, aim: number, n: number) => {
    let goals = 0; k.learns = k.habit = 0
    for (let i = 0; i < n; i++) {
      for (const o of w.all) if (o !== f && o !== k) o.put(-13, o.side ? -10 - o.i * 2 : -18 + o.i, 0)
      const { line } = ball, out = Math.min(2.6, far * 0.3); f.put(x, 23 - far, 0); k.put((x * out) / far, 23 - out, Math.PI); k.saved = -9; k.key = -1; k.shot = null; k.cool = 0
      ball.kick([0, 0, 0], { by: g.ctx.room.me }); line.p.set(x, 0.13, 23.5 - far); line.v.set(0, 0, 2); line.w.set(0, 0, 0); w.holder = w.pass = null; w.last = f; f.run.x = 0; f.run.z = 0.5; await g.run(300)
      let saved = false; const was = w.saves; w.saves = () => { saved = true }; w.touch.shoot(f, power, aim)
      for (let j = 0; j < 14 && !saved; j++) { await g.run(100); if (Math.abs(ball.position.z) > 23.13) { goals++; break } } w.saves = was; await g.run(200)
    }
    return goals / n
  }
  const same = [await row(0, 10, 0.45, 1, 24), await row(6, 11, 0.45, -1, 24), await row(0, 14, 0.7, 1, 24), await row(0, 18, 0.95, 1, 24), await row(9, 9, 0.7, 1, 24)]
  const all = (await row(6, 7, 0.95, 1, 12)) + (await row(0, 6, 0.45, 1, 12)); note('range', same, all)
  for (const share of same) expect(share).toBeLessThan(0.75)
  expect(same.reduce((a, b) => a + b, 0)).toBeGreaterThan(0.4); expect(all).toBeGreaterThan(0.6); expect(g.errors).toEqual([])
}, 240_000)

// What a changed browser says is measured by the others: how far legs carry, how far a boot reaches, who lies on the ground.
test('a changed browser neither shoots from afar nor jumps to the ball nor throws everybody over', async () => {
  type Any = any // eslint-disable-line @typescript-eslint/no-explicit-any
  const t = await table('football', { seed: 5, wire: { ping: 80, jitter: 0.2 }, formats: [side(1)] }), all = await t.match(2), [bad, good] = all as Any[], g = of(bad) as Any, h = of(good) as Any, mine = g.me.seat.side as number, s = mine ? -1 : 1
  await t.run(6000)
  let told = 0, down = 0, looks = 0; const before = h.ball.seen.refused
  for (let i = 0; i < 900 && told < 15; i++) {
    await t.run(100); const b = g.ball; if (b.held) continue
    // From far away, into the other goal.
    if (Math.min(...g.figs[mine].map((f: Any) => Math.hypot(f.x - b.position.x, f.z - b.position.z))) > 5) { told++; const x = -b.position.x, z = s * 23.5 - b.position.z, l = Math.hypot(x, z); bad.room.tellBall(bad.room.me.n, (w: Any) => { w.u8(128).u32(b.line.now); for (const v of [b.position.toArray(), b.velocity.toArray(), [(x / l) * 37, 3, (z / l) * 37], [0, 0, 0]]) w.f32(v[0]).f32(v[1]).f32(v[2]) }) }
  }
  await t.run(1000); expect(told).toBeGreaterThan(8); expect(h.ball.seen.refused - before).toBeGreaterThanOrEqual(told - 1)
  // Everybody of the other side falls over, says he.
  for (let i = 0; i < 80; i++) { await t.run(100); for (let k = 0; k < 5; k++) bad.room.send('trip', [1 - mine, k], { now: true }); looks += 5; down += h.figs[1 - mine].filter((f: Any) => f.down).length }
  expect(down / looks).toBeLessThan(0.15)
  // His figure is always wherever the ball is. On the other screen it runs there on its legs.
  let most = 0, was: Any = null, at = 0
  for (let i = 0; i < 150; i++) { const f = g.figs[mine][g.me.who]; if (!g.ball.held && i % 10 === 0) { f.x = -f.x; f.z = -f.z } await t.run(100); const o = h.figs[mine][g.me.who]; if (h.ball.held || g.ball.held) { was = null; continue } if (was && was.i === o.i && ++at) most = Math.max(most, Math.hypot(o.x - was.x, o.z - was.z)); was = { i: o.i, x: o.x, z: o.z } }
  note('jumps', most, at); expect(at).toBeGreaterThan(30); expect(most).toBeLessThan(6.5)
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)

// A creator who only says "against each other" has shaped no format. Then there are two sides from the start.
test('without a format there are two sides, and the match has an end', async () => {
  const t = await table('football', { seed: 6, wire: { ping: 80, jitter: 0.2 }, minutes: 1 }), all = await t.match(2)
  for (const c of all) c.prove(); await t.run(200); expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
  for (const c of all) { const { figs } = of(c); expect(figs.map((l) => l.length)).toEqual([5, 5]); for (const f of of(c).all) expect(Math.sign(f.z)).toBe(f.side ? 1 : -1) }
  expect(await t.until(() => all.every((c) => c.results.length > 0), 240_000)).toBe(true)
  expect(goals(all[0]!)).toBe(goals(all[1]!)); expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 180_000)

test('four people, two on each side, and the host leaves: the match goes on to its end', async () => {
  const t = await table('football', { seed: 9, wire: { ping: 90, jitter: 0.2, loss: 0.01 }, formats: [side(2)] }), all = await t.match(4)
  await t.run(30_000)
  const host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host)
  host.close()
  await t.run(6000)
  // Everybody on the pitch is steered by somebody who is still there. While two of one side change figures, that takes a moment.
  expect(await t.until(() => rest[0]!.results.length > 0 || of(rest[0]!).all.every((_, k) => rest.some((c) => of(c).mine(of(c).all[k]!))), 2000)).toBe(true)
  expect(await t.until(() => rest.every((c) => c.results.length > 0), 240_000)).toBe(true)
  note('four', rest.map(goals), rest[0]!.results[0], 'bytes', rest[0]!.up.most, rest[0]!.down.most)
  expect(rest.filter((c) => c.host)).toHaveLength(1)
  expect(new Set(rest.map(goals)).size).toBe(1)
  expect(new Set(rest.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 240_000)

// One comes late, one loads the page again, one loses his line for three seconds.
test('late, loaded again or cut off for a moment: everybody has the same match and steers one figure', async () => {
  const t = await table('football', { seed: 12, wire: { ping: 90, jitter: 0.2 }, formats: [side(2)] }), all = await t.match(3)
  await t.run(25_000)
  const late = await t.sit(), four = [...all, late]
  const good = async (why: string) => {
    expect(await t.until(() => four.every((c) => c.ready && c.room.playing && !!of(c)?.ball.score), 12_000), why).toBe(true); await t.run(3000)
    expect(await t.until(() => { const pos = four.map((c) => of(c).ball.position); return new Set(four.map(goals)).size === 1 && pos.every((p) => p.distanceTo(pos[0]!) < 1.5) && four.every((c) => of(c).me.who >= 0) && of(all[0]!).all.every((_, k) => four.filter((c) => of(c).mine(of(c).all[k]!)).length === 1) }, 8000), why).toBe(true)
    const far = four.map((c) => Math.max(...of(c).all.map((f, k) => { const o = of(all[0]!).all[k]!; return Math.hypot(f.x - o.x, f.z - o.z) }))); note(why, goals(all[0]!), far); for (const d of far) expect(d, why).toBeLessThan(4)
  }
  await good('late'); expect(late.room.me.side).not.toBe(undefined)
  four.find((c) => !c.host && c !== late)!.reload(); await good('loaded again')
  four.find((c) => !c.host && c !== late)!.cut(3000); await t.run(3500); await good('cut off')
  expect(await t.until(() => four.every((c) => c.results.length > 0), 240_000)).toBe(true)
  expect(new Set(four.map(goals)).size).toBe(1); expect(new Set(four.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([]); t.close()
}, 240_000)

// Two people, and nobody touches a key: the computers of the other side still come and take the ball.
test('whoever keeps standing with the ball loses it, and computers have no names over their heads', async () => {
  const t = await table('football', { seed: 5, wire: { ping: 100, jitter: 0.2 }, formats: [side(1)] }), all = [await t.sit({ bot: false }), await t.sit({ bot: false })]
  expect(await t.until(() => all.every((c) => c.ready && c.room.playing && (of(c) as unknown as { opened?: boolean } | undefined)?.opened), 60_000)).toBe(true)
  const first = (of(all[0]!) as unknown as { kicks: number }).kicks
  expect(await t.until(() => all.every((c) => of(c).ball.last?.side === 1 - first), 9000)).toBe(true)
  // And it goes on like that: the ball does not lie between two people who have put their phones down.
  let rest = 0, most = 0, was = { x: 0, z: 0 }; const sides = new Set<number>()
  for (let i = 0; i < 450; i++) { await t.run(100); const b = of(all[0]!).ball, p = b.position; if (b.last) sides.add(b.last.side); if (b.held || b.score!.phase !== 'play' || Math.hypot(p.x - was.x, p.z - was.z) > 1.5) { was = { x: p.x, z: p.z }; rest = 0 } else most = Math.max(most, ++rest) }
  note('ball rested between two who sleep', most / 10); expect(most).toBeLessThan(70); expect(sides.size).toBe(2)
  // The computers have played well enough for goals. Nobody who only stood there gets anything for them, no points and no moment.
  expect(await t.until(() => goals(all[0]!).length > 1, 90_000)).toBe(true); await t.run(4000)
  for (const c of all) expect(c.ctx!.run.score).toBe(0)
  for (const c of all) expect([...(c.ctx!.hud as unknown as { marks: Map<string, unknown> }).marks.keys()].filter((k: string) => k.startsWith('seat') && c.room.seats[+k.slice(4)]?.bot)).toEqual([])
  expect(t.errors()).toEqual([]); t.close()
}, 120_000)

// The builder copies what stands in the guide, so it has to run.
test('the penalties of the guide are a whole game', async () => {
  const main = readFileSync('games/docs/real-footballer.md', 'utf8').match(/```js game\n([\s\S]*?)```/)![1]!, manifest = JSON.parse(readFileSync('games/templates/football/manifest.json', 'utf8')) as Record<string, unknown>
  const own = { ...manifest, moments: [{ key: 'goal', label: 'a goal' }], params: {}, dials: [] } as Record<string, unknown>; delete own.match; delete own.rooms
  const g = await alone(await build({ main, manifest: own }), { seed: 3 })
  for (let i = 0; i < 400 && !g.said.some((m) => m.t === 'runEnd'); i++) await g.run(100)
  expect(g.errors).toEqual([]); expect(g.said.some((m) => m.t === 'runEnd')).toBe(true)
}, 60_000)
