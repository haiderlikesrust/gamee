import { appendFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import type { SharedBall } from '../games/engine/ball'
import { SAYS } from '../games/engine/goals'
import { FIELD, goalsFormat } from './ball-games'
import { table, type Chair } from './room-kit'

// Goals in the worst moment: the host goes while the ball is in the air, a side leaves, nobody scores, somebody wants a new
// kick-off whenever it gets dangerous. Whole matches with the real engine and the real rooms program.

const game = (c: { made?: Chair['made'] }) => c.made!.game as unknown as { ball: SharedBall; cars: { driven: boolean; teleport(at: object, yaw: number): void }[] }
const goals = (c: Chair) => game(c).ball.score!
const note = (...a: unknown[]) => { if (process.env.MEASURE) appendFileSync(process.env.MEASURE, `${a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')}\n`) }
const same = (all: readonly Chair[]) => new Set(all.map((c) => `${goals(c).of(0)} ${goals(c).of(1)} ${goals(c).play} ${goals(c).part}`)).size
const format = (n: number, time: object = {}) => ({ ...goalsFormat(n), time: { ...goalsFormat(n).time, ...time } }) as never

/** Everybody sits, the first kick-off is over, and all cars stand still. */
async function begin(people: number, n: number, { ping = 80, time = {}, seed = 43 }: { ping?: number; time?: object; seed?: number } = {}) {
  const t = await table(FIELD as never, { seed, wire: { ping }, formats: [format(n, time)] }), all = await t.match(people, { bot: false })
  await t.until(() => all.every((c) => game(c).ball && !game(c).ball.held), 20_000); await t.run(300)
  return { t, all, on: (side: number) => all.filter((c) => c.room.me.side === side) }
}
/** The one car that this person drives stands behind the ball and sends it off. */
async function shoot(t: { run(ms: number): Promise<unknown> }, c: Chair, speed = 40) {
  const z = c.room.me.side === 0 ? 1 : -1, { x, z: at } = game(c).ball.position
  game(c).cars.find((x) => x.driven)!.teleport({ x, y: 0, z: at - 3.5 * z }, z > 0 ? 0 : Math.PI)
  await t.run(300); game(c).ball.kick([0, 2, speed * z])
}

test.each(['when it is over the line', 'a moment later', 'when the goal is told'])('the host leaves %s: all others have the same goal, and the match goes on', async (when) => {
  const { t, all, on } = await begin(4, 2), host = all.find((c) => c.host)!, rest = all.filter((c) => c !== host), taking = 1 - host.room.me.side
  await shoot(t, host.room.me.side === 0 ? on(0)[0]! : on(1)[0]!)
  const z = taking ? 1 : -1, over = () => game(host).ball.position.z * z > 41.7
  await t.until(over, 5000); if (when === 'a moment later') await t.run(120); if (when === 'when the goal is told') await t.until(() => goals(host).phase === 'goal', 5000)
  host.leave()
  await t.run(9000)
  note('host leaves', when, rest.map((c) => [goals(c).of(0), goals(c).of(1), goals(c).play, goals(c).phase]))
  expect(same(rest)).toBe(1)
  expect(goals(rest[0]!).of(1 - taking)).toBe(1); expect(goals(rest[0]!).play).toBe(2)
  // Somebody else looks after the ball now. It can still be hit, and all of them see it fly.
  const next = rest.find((c) => c.room.me.side === 1 - taking)!, hits = game(next).ball.line.touches.length
  await shoot(t, next); await t.run(700)
  expect(game(next).ball.line.touches.length).toBeGreaterThan(hits)
  const k = game(next).ball.line.now - 40; for (const c of rest) { const a = game(c).ball.line.state(k), b = game(next).ball.line.state(k); expect(Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)).toBeLessThan(0.05) }
  await t.run(4000); expect(same(rest)).toBe(1)
  for (const c of rest) expect(c.errors).toEqual([])
  t.close()
}, 60_000)

describe('the end', () => {
  // The ball lies still and nobody can hit it, on every screen the same.
  const freeze = (all: readonly Chair[]) => { for (const c of all) game(c).ball.line.hold(game(c).ball.line.now, 1e7, game(c).ball.home) }
  const thaw = (all: readonly Chair[], k: number) => { for (const c of all) for (const h of game(c).ball.line.holds as { from: number; to: number }[]) if (h.to >= 1e7) h.to = k }

  test('a draw without overtime is a draw for everybody', async () => {
    const { t, all } = await begin(2, 1, { time: { minutes: 1, extra: false } })
    freeze(all); await t.until(() => all.every((c) => c.overs.length > 0), 120_000)
    note('draw', all.map((c) => [c.overs, c.results.map((r) => r.says)]))
    for (const c of all) { expect(goals(c).winner).toBe(null); const says = c.results[0]!.says as number[]; expect(says[0]).toBe(says[1]) }
    t.close()
  }, 60_000)

  test('a draw goes into overtime, and the next goal decides on every screen', async () => {
    const { t, all, on } = await begin(2, 1, { time: { minutes: 1 } })
    freeze(all); await t.until(() => all.every((c) => goals(c).part === 'extra'), 90_000); await t.until(() => all.every((c) => goals(c).phase === 'play'), 20_000)
    thaw(all, Math.max(...all.map((c) => game(c).ball.line.now)) + 4); await t.run(400)
    await shoot(t, on(1)[0]!); await t.until(() => all.every((c) => c.overs.length > 0), 30_000)
    note('overtime', all.map((c) => [goals(c).of(0), goals(c).of(1), goals(c).part, c.overs, c.results.map((r) => r.says)]))
    for (const c of all) { expect(goals(c).winner).toBe(1); const says = c.results[0]!.says as number[]; expect(says[on(1)[0]!.seat]).toBe(1); expect(says[on(0)[0]!.seat]).toBe(2) }
    t.close()
  }, 60_000)

  test('a side that leaves has not won, whatever stood on the board', async () => {
    const { t, all, on } = await begin(4, 2), [a, b] = on(0), left = on(1)
    await shoot(t, a!); await t.run(3000); expect(goals(left[0]!).of(0)).toBe(1)
    a!.leave(); b!.leave(); await t.until(() => left.every((c) => c.overs.length > 0), 240_000)
    note('left', left.map((c) => [c.overs, c.results.map((r) => r.says)]))
    for (const c of left) { expect(c.overs.length).toBe(1); expect(c.errors).toEqual([]) }
    void all; t.close()
  }, 120_000)
})

describe('a changed browser', () => {
  test('nobody gets a new kick-off while the ball is somewhere else', async () => {
    const { t, all, on } = await begin(2, 1), bad = on(1)[0]!, { ball } = game(bad)
    for (const side of [1, 0]) {
      bad.room.tellGoal(bad.room.me, 0, { play: goals(bad).play, side, k: ball.line.now - 10, is: SAYS.again, by: 255, assist: 255, at: ball.position.clone().set(0, 2, 42), speed: 30 })
      await t.run(3000)
      if (side === 1) for (const c of all) expect(goals(c).play).toBe(1)
    }
    for (const c of all) expect(goals(c).of(0) + goals(c).of(1)).toBe(0)
    expect(same(all)).toBe(1)
    t.close()
  }, 60_000)

  test('whoever says every time that a goal was none does not keep the ball in his goal', async () => {
    const { t, all, on } = await begin(2, 1), bad = on(1)[0]!, good = on(0)[0]!
    ;(goals(bad) as unknown as { taker(): null }).taker = () => null
    const told = goals(bad).told.bind(goals(bad)); goals(bad).told = (from, g) => { told(from, g); if (g.is === SAYS.again && !from.me) bad.room.tellGoal(bad.room.me, 0, { ...g, is: SAYS.no }) }
    await shoot(t, good); await t.run(16_000)
    note('denies', all.map((c) => [goals(c).play, goals(c).worth(0), goals(c).worth(1)]))
    for (const c of all) expect(goals(c).play).toBeGreaterThan(1)
    expect(goals(good).worth(0)).toBe(1)
    t.close()
  }, 60_000)
})
