import { readFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { saveProblem } from '../src/lib/saves'
import { alone, build } from './room-kit'

// The two saved worlds of the block game, Build in peace and My world: each has its share of the save, none is thrown away
// without a word, and the bag is saved also when the land is full. And what Use does with a boat in the hand.

type Alone = Awaited<ReturnType<typeof alone>>
interface World { seed: number; get(x: number, y: number, z: number): string | null; set(x: number, y: number, z: number, b: string | null, meta?: number): unknown; pack(): string; unpack(text: string): boolean; cellAt(p: unknown): [number, number, number]; start: { at: { x: number; y: number; z: number } } }
interface Record_ { v: number; seed: number; land: string; b: unknown[][]; p: number[]; d: unknown[]; a: unknown[][]; day: number; h: number }
const game = () => build({
  manifest: JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/blocks/manifest.json'), 'utf8')) as Record<string, unknown>,
  main: `import { BlockWorld } from '@ploot/engine'
    import game from '../games/templates/blocks/main.js'
    const { load } = BlockWorld.prototype, { setup } = game
    let ctx
    BlockWorld.prototype.load = function (e) { ctx.lab = this; return load.call(this, e) }
    export default Object.assign(game, { setup(c) { ctx = c; return setup.call(game, c) } })`,
})
const PEACE = 'Build in peace', MINE = 'My world'
const worldOf = (g: Alone) => (g.ctx as unknown as { lab: World }).lab
const saves = (g: Alone) => g.said.flatMap((m) => (m.t === 'save' ? [m.text] : []))
const keepOf = (g: Alone) => (JSON.parse(saves(g).at(-1)!) as { keep: { peace: string; island: string } }).keep
const mineOf = (g: Alone) => JSON.parse(keepOf(g).island) as Record_
const buttons = (g: Alone) => [...(g.page.doc as unknown as { querySelectorAll(s: string): Iterable<{ textContent: string; click(): void }> }).querySelectorAll('button')]
const press = (g: Alone, words: string) => { const b = buttons(g).find((x) => x.textContent.includes(words)); if (!b) throw new Error(`No button "${words}"`); b.click() }
const T = (keep: object) => JSON.stringify({ start: {}, keep })
async function visit(mode: string, save: string | null) { const g = await alone(await game(), { bot: false, setup: { save } }); await g.run(300); press(g, mode); await g.run(700); return g }
/** The page is hidden for a moment, and that saves. */
async function store(g: Alone) { g.page.hide(true); await g.run(300); g.page.hide(false); await g.run(100); if (buttons(g).some((b) => b.textContent.includes('Resume'))) press(g, 'Resume'); await g.run(300) }
const KINDS = ['brick', 'plank', 'glass', 'wool', 'stone', 'sand', 'ice', 'cobble']
let r = 1
const dice = (n: number) => (r = (r * 48271) % 2147483647) % n
/** Single blocks in the air until the packed world has that many characters. */
function grow(w: World, chars: number) { while (w.pack().length < chars) for (let i = 0; i < 60; i++) w.set(5 + dice(150), 40 + dice(20), 5 + dice(150), KINDS[dice(8)]!); return w.pack() }

test('a full world of peace leaves My world its share, and the other way round', async () => {
  const g = await visit(PEACE, null), w = worldOf(g)
  const peace = grow(w, 17_200)
  await store(g)
  expect(keepOf(g).peace).toBe(peace)
  const built = saves(g).at(-1)!
  grow(w, 18_600); await store(g)
  // More than its share is not saved, and the old text stays.
  expect(saves(g).at(-1)).toBe(built)
  expect(g.page.text()).toContain('Build in peace is full')
  expect(g.errors).toEqual([]); g.page.close()

  const m = await visit(MINE, built), island = worldOf(m), land = grow(island, 10_500)
  await store(m)
  expect(mineOf(m).land).toBe(land)
  expect(keepOf(m).peace).toBe(peace)
  expect(saveProblem(saves(m).at(-1)!)).toBeNull()
  // Now the land is full. The bag and the place go on being saved, with the last land that fitted.
  grow(island, 16_000)
  m.ctx.player!.teleport({ x: island.start.at.x + 2, y: island.start.at.y, z: island.start.at.z } as never)
  await store(m)
  const after = mineOf(m)
  expect(after.land).toBe(land)
  expect(after.p[0]).toBeCloseTo(island.start.at.x + 2, 0)
  expect(m.page.text()).toContain('My world is full. Your bag, health and place are saved')
  expect(m.page.text()).toContain('New blocks')
  expect(m.errors).toEqual([])
  const text = saves(m).at(-1)!
  m.page.close()

  const next = await visit(MINE, text)
  expect(worldOf(next).pack()).toBe(land)
  expect(next.errors).toEqual([]); next.page.close()
}, 60_000)

test('an old world of peace that is larger than its share stays, and may be saved as long as it does not grow', async () => {
  const g = await visit(PEACE, null), w = worldOf(g), old = grow(w, 25_000)
  g.page.close()
  const n = await visit(PEACE, T({ peace: old, island: '' })), mine = worldOf(n)
  expect(mine.pack()).toBe(old)
  grow(mine, old.length + 200); await store(n)
  expect(n.page.text()).toContain('Build in peace is full')
  expect(saves(n).every((s) => (JSON.parse(s) as { keep: { peace: string } }).keep.peace === old)).toBe(true)
  // Taking down helps, also while it is still larger than its share.
  mine.unpack(old)
  for (let x = 5; x < 60; x++) for (let z = 5; z < 155; z++) for (let y = 40; y < 60; y++) if (KINDS.includes(mine.get(x, y, z) ?? '') && y > 50) mine.set(x, y, z, null)
  const less = mine.pack()
  expect(less.length).toBeLessThan(old.length)
  expect(less.length).toBeGreaterThan(18_000)
  await store(n)
  expect(keepOf(n).peace).toBe(less)
  expect(n.errors).toEqual([]); n.page.close()

  // My world has only what is left, says whose room it is, and touches nothing.
  const m = await visit(MINE, T({ peace: old, island: '' }))
  grow(worldOf(m), 10_000); await store(m)
  expect([keepOf(m).peace === old, mineOf(m).land]).toEqual([true, ''])
  expect(m.page.text()).toContain('Build in peace takes its room')
  expect(m.errors).toEqual([]); m.page.close()
}, 60_000)

test.each([
  ['of another island', JSON.stringify({ v: 1, seed: 99, land: '', b: [] }), 'My world was saved on another island'],
  ['whose land is of another island', JSON.stringify({ v: 1, seed: 7, land: '1;160x64x160;99;x;stone;AAAA', b: [] }), 'My world was saved on another island'],
  ['nobody can read', '{"v":1,', 'Your save of My world cannot be read'],
  ['with a broken land', JSON.stringify({ v: 1, seed: 7, land: '1;160x64x160;7;x;stone;____', b: [] }), 'Your save of My world cannot be read'],
])('a My world %s: the player decides, and Build in peace stays', async (_, island, words) => {
  const peace = '1;160x64x160;7;y;gone_block:3;gAAhBA', save = T({ peace, island })
  const keep = await visit(MINE, save)
  expect(keep.page.text()).toContain(words)
  press(keep, 'Keep the old save'); await keep.run(500)
  worldOf(keep).set(10, 40, 10, 'brick'); await store(keep)
  expect(saves(keep).every((s) => (JSON.parse(s) as { keep: object }).keep && s.includes(JSON.stringify(island)))).toBe(true)
  expect(keep.page.text()).toContain('This visit')
  expect(keep.errors).toEqual([]); keep.page.close()

  const fresh = await visit(MINE, save)
  press(fresh, 'Begin a new one'); await fresh.run(500)
  worldOf(fresh).set(10, 40, 10, 'brick'); await store(fresh)
  expect(mineOf(fresh)).toMatchObject({ v: 1, seed: 7, land: worldOf(fresh).pack() })
  expect(keepOf(fresh).peace).toBe(peace)
  expect(fresh.errors).toEqual([]); fresh.page.close()
}, 60_000)

test('a world of peace from another island is not written over either', async () => {
  const save = T({ peace: '1;160x64x160;99;x;stone;AAAA', island: '' }), g = await visit(PEACE, save)
  expect(g.page.text()).toContain('Build in peace was saved on another island')
  press(g, 'Keep the old save'); await g.run(300)
  worldOf(g).set(10, 40, 10, 'brick'); await store(g)
  expect(saves(g).every((s) => s === save)).toBe(true)
  expect(g.errors).toEqual([]); g.page.close()
}, 60_000)

test('the animals of the player come back, also from an old save', async () => {
  const g = await visit(MINE, null), { x, y, z } = worldOf(g).start.at
  await store(g)
  const first = mineOf(g); g.page.close()
  const herd = [['woolly', x + 3, y, z, 14, 50], ['woolly', x + 4, y, z + 2, 101, 20], ['cow', 0, 0, 0, 1, 1], ['longear', 1e9, y, z, 3, 50]]
  const n = await visit(MINE, T({ peace: '', island: JSON.stringify({ ...first, a: herd }) }))
  await n.run(1000)
  expect(n.ctx.mobs.list.filter((m) => m.kind === 'woolly' && !m.dead).length).toBeGreaterThanOrEqual(2)
  await store(n)
  const rows = mineOf(n).a
  expect(rows.map((a) => [a[0], a[4]])).toEqual([['woolly', 14], ['woolly', 101]])
  expect(rows[1]![5]).toBeLessThan(40)
  expect(n.errors).toEqual([]); n.page.close()
}, 60_000)

test('with a boat in the hand on land Use still opens the workbench, and speaks up only when nothing else took it', async () => {
  const g = await visit(MINE, null), first = worldOf(g)
  await store(g)
  const rec = mineOf(g), [x, y, z] = first.cellAt(first.start.at)
  g.page.close()
  const n = await visit(MINE, T({ peace: '', island: JSON.stringify({ ...rec, b: [[0, 'boat', 1, 0]], slot: 0, a: [] }) })), w = worldOf(n), p = n.ctx.player!
  const use = async () => { n.page.key('KeyE'); await n.run(100); n.page.key('KeyE', false); await n.run(200) }
  p.pitch = 1; await n.run(300); await use()
  expect(n.page.text()).toContain('Step into water first')
  p.pitch = 0
  for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) if (Math.max(Math.abs(i), Math.abs(k)) === 2) for (const up of [0, 1, 2]) w.set(x + i, y + up, z + k, 'workbench')
  await n.run(300); await use()
  expect(n.page.text()).toContain('Workbench')
  expect((n.ctx.hud as unknown as { asking: boolean; paused_: boolean }).paused_).toBe(true)
  expect(n.errors).toEqual([]); n.page.close()
}, 60_000)
