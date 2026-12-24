import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { ROOM_KINDS } from '../src/lib/rooms'
import { unwired } from '../src/lib/server/ai/wiring'
import { ARENA } from './room-games'
import { table, type Source } from './room-kit'

// The builder copies what stands in games/docs/together.md, so it has to run.
const guide = readFileSync(path.resolve(import.meta.dirname, '../games/docs/together.md'), 'utf8')
const example = guide.match(/```js\n(import[\s\S]*?)```/)![1]!
const game = { ...(ARENA as object), main: example } as Source & { manifest: Parameters<typeof unwired>[0] }

test.each(['fight', 'last'])('the example of the guide runs as a %s, and all see the same', async (kind) => {
  const t = await table(game, { seed: 5, kind, minutes: 1, wire: { ping: 100, loss: 0.01 } }), all = await t.match(3)
  await t.run(12_000)
  for (const c of all) c.prove()
  await t.run(300)
  const proofs = all.map((c) => c.proofs.at(-1)!)
  expect(new Set(proofs.map((p) => p.begun)).size).toBe(1)
  expect(proofs.every((p) => p.refused === 0)).toBe(true)
  // Whoever moves is seen moving by the others.
  for (const c of all) for (const [i, p] of proofs.entries()) if (all[i] !== c && proofs[all.indexOf(c)]!.moved[c.seat]! > 3) expect(p.moved[c.seat]!).toBeGreaterThan(1)
  expect(await t.until(() => all.every((c) => c.results.length > 0), 120_000)).toBe(true)
  expect(t.errors()).toEqual([])
  t.close()
}, 120_000)

test('a chest belongs to whoever is first in the common order, and all agree on it', async () => {
  const t = await table(game, { seed: 6, kind: 'fight', minutes: 1, bots: false, wire: { ping: 150 } }), [a, b] = await t.match(2, { bot: false }), all = [a!, b!]
  await t.run(500)
  const before = all.map((c) => c.ctx.pickups.list.length)
  // Both stand on the same chest at the same moment. Its place is in the first heart that lies there afterwards.
  for (const c of all) c.room.send('chest', 2)
  await t.run(1500)
  expect(all.map((c) => c.ctx.pickups.list.length)).toEqual(before.map((n) => n + 1))
  expect(all.map((c) => c.ctx.run.score).toSorted((x, y) => x - y)).toEqual([0, 25])
  t.close()
}, 60_000)

test('the guide names every kind, and what it cannot do is what a build is refused for', () => {
  for (const k of [...ROOM_KINDS, 'team']) expect(guide).toContain(`\`${k}\``)
  const m = { ...game.manifest, moments: [], packs: [], dials: [], params: {}, without: [] } as Parameters<typeof unwired>[0]
  expect(unwired(m, example)).toEqual([])
  for (const name of guide.match(/Not yet with others: `ctx\.([^`]+)`/)![1]!.split(', ')) expect(unwired(m, `${example}\nctx.${name}({})`)).toEqual([expect.stringContaining(`ctx.${name}`)])
  expect(unwired(m, 'export default 1')).toEqual([expect.stringContaining('never uses ctx.room')])
  expect(unwired({ ...m, rooms: [] }, example)).toEqual([expect.stringContaining('rooms in manifest.json is empty')])
  expect(unwired({ ...m, rooms: [] }, 'const room = dungeon.next(); room.fill(3)')).toEqual([])
})
