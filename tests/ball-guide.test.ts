import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import type { SharedBall } from '../games/engine/ball'
import { unwired } from '../src/lib/server/ai/wiring'
import { FIELD, goalsFormat } from './ball-games'
import { alone, build, table, type Source } from './room-kit'

// The builder copies what stands in games/docs/ball.md, so it has to run.
const guide = readFileSync(path.resolve(import.meta.dirname, '../games/docs/ball.md'), 'utf8')
const example = guide.match(/```js\n(import[\s\S]*?)```/)![1]!
const game = { ...(FIELD as object), main: example } as Source
const goals = (ctx: unknown) => (ctx as { room: { balls: SharedBall[] } }).room.balls[0]!.score!.list.map((g) => g.side).join('')

test('alone the example of the guide is a match with goals and an end', async () => {
  const g = await alone(await build(game), { seed: 3 })
  await g.run(200_000)
  expect(goals(g.ctx).length).toBeGreaterThan(0)
  await g.run(120_000)
  expect(g.said.some((m) => m.t === 'runEnd')).toBe(true)
  expect(g.errors).toEqual([])
}, 120_000)

test('with others both see the same goals, and the room ends the match', async () => {
  const t = await table(game, { seed: 4, wire: { ping: 100, jitter: 0.2 }, formats: [goalsFormat(2) as never] }), all = await t.match(2)
  // The builder's own check asks for this right after startRun, and rests a game in which it differs.
  for (const c of all) c.prove(); await t.run(200); expect(new Set(all.map((c) => c.proofs[0]!.begun)).size).toBe(1)
  expect(await t.until(() => all.every((c) => c.results.length > 0), 400_000)).toBe(true)
  expect(goals(all[0]!.ctx).length).toBeGreaterThan(0)
  expect(goals(all[0]!.ctx)).toBe(goals(all[1]!.ctx))
  expect(new Set(all.map((c) => JSON.stringify(c.results[0]!.says))).size).toBe(1)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('what the guide says about the manifest is what a build is checked for', () => {
  const m = { ...FIELD.manifest, packs: [], without: [] } as unknown as Parameters<typeof unwired>[0]
  expect(unwired(m, example)).toEqual([])
  expect(unwired({ ...m, match: { ...m.match!, has: ['bots'] } }, example)).toEqual([expect.stringContaining('points would decide')])
  expect(unwired(m, example.replace('goals: [{ side: 0', 'gates: [{ side: 0'))).toEqual([expect.stringContaining('never makes a ball')])
  for (const word of ['"goals"', '`most`', '`first`']) expect(guide).toContain(word)
})
