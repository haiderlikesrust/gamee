import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { saveProblem } from '../src/lib/saves'
import { alone, build, trace, type AloneOptions } from './room-kit'

// The finished games with the real engine in plain Node: played, closed, opened again with what they had saved, and with
// saves nobody should trust.

const GAMES = ['blocks', 'cards', 'dash', 'fps', 'puzzle', 'racer', 'runner', 'slasher', 'towers']
type Alone = Awaited<ReturnType<typeof alone>>
const open = async (name: string, save: string | null | undefined, o: AloneOptions = {}) => alone(await build(name), { ...o, setup: { ...o.setup, ...(save !== undefined && { save }) } })
const saves = (g: Alone) => g.said.flatMap((m) => (m.t === 'save' ? [m.text] : []))
const starts = (g: Alone) => g.said.filter((m) => m.t === 'runStart')
const press = (g: Alone, words: string) => { const b = [...(g.page.doc as unknown as { querySelectorAll(s: string): Iterable<{ textContent: string; click(): void }> }).querySelectorAll('button')].find((x) => x.textContent.includes(words)); if (!b) throw new Error(`There is no button "${words}" in: ${g.page.text()}`); b.click() }
const T = (start: object, keep: object = {}) => JSON.stringify({ start, keep })

describe.each(GAMES)('%s', (name) => {
  test('played, opened again with its own save, and with one full of nonsense', async () => {
    const first = await open(name, null, { seed: 3 })
    await first.run(45_000)
    expect(first.errors).toEqual([])
    const own = saves(first)
    for (const t of own) expect(saveProblem(t)).toBeNull()
    first.page.close()

    const known = own.length ? JSON.parse(own.at(-1)!) as Record<string, Record<string, unknown>> : { start: {}, keep: {} }
    /** The same keys with other things in them. */
    const nonsense = (by: (v: unknown) => unknown): string => JSON.stringify(Object.fromEntries(Object.entries(known).map(([k, o]) => [k, Object.fromEntries(Object.entries(o).map(([q, v]) => [q, by(v)]))])))
    const bad = [
      nonsense(() => null), nonsense((v) => (typeof v === 'number' ? 1e300 : typeof v === 'string' ? '\u0000<b>;;;' : Array.isArray(v) ? [{}, [], null, 'x', -1] : { a: { b: 1 }, x: 'y', '1': -5 })),
      nonsense((v) => (typeof v === 'number' ? -7.5 : typeof v === 'string' ? '1;160x64x160;7;x;stone;AAAA' : Array.isArray(v) ? ['nope'] : { '1': 'abc', two: null })),
      T({ stranger: 'x'.repeat(20_000) }, { stranger: [[[[1]]]] }),
    ]
    for (const save of [...new Set([...own.slice(-1), ...bad])]) {
      const again = await open(name, save, { seed: 4 })
      await again.run(12_000)
      expect([save.slice(0, 200), again.errors]).toEqual([save.slice(0, 200), []])
      expect(starts(again).length).toBeGreaterThan(0)
      expect(starts(again).some((m) => 'carried' in m)).toBe(false)
      again.page.close()
    }
  }, 240_000)
})

/** What the world looks like in every second of a run from the start. */
async function ranked(name: string, save: string | null | undefined, seconds = 25) {
  const g = await open(name, save, { seed: 8 }), out: string[] = []
  for (let i = 0; i < seconds; i++) { await g.run(1000); out.push(trace(g.ctx)) }
  expect(g.errors).toEqual([])
  expect(starts(g)[0]).toEqual({ t: 'runStart' })
  g.page.close()
  return out
}
test.each([
  ['puzzle', T({ reached: 7, tries: { 1: 4, 7: 3 } })], ['dash', T({ sets: 4, goals: { coins: 3, distance: 2, jumps: 5 } })],
] as const)('%s: a run from the start is the same for everybody, whatever he has reached', async (name, save) => {
  const fresh = await ranked(name, null)
  expect(await ranked(name, save)).toEqual(fresh)
  // And in a match, or on a page that keeps nothing.
  expect(await ranked(name, undefined)).toEqual(fresh)
}, 120_000)

test('Puzzle: "Continue" goes on at the tray that was reached, counts nowhere, and the way back to the start is open', async () => {
  // The number of the tray stands on a plate in the picture, so the game itself says which one it is.
  const main = `import game from '../games/templates/puzzle/main.js'
    import { Game } from '../games/templates/puzzle/game.js'
    const { open } = Game.prototype
    Game.prototype.open = function (n, ...more) { this.ctx.lab = n; return open.call(this, n, ...more) }
    export default game`
  const g = await alone(await build({ main, manifest: JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/puzzle/manifest.json'), 'utf8')) }), { bot: false, setup: { save: T({ reached: 4, tries: {} }, { stars: { 1: 3, 2: 2, 3: 1 } }) } })
  const tray = () => (g.ctx as unknown as { lab: number }).lab
  await g.run(500)
  expect(g.page.text()).toContain('Continue')
  expect(g.page.text()).toContain('From the start (ranked)')
  press(g, 'Continue')
  await g.run(1500)
  expect(starts(g)).toEqual([{ t: 'runStart', carried: true }])
  expect(tray()).toBe(4)
  g.ctx.run.end({ title: 'Over' })
  await g.run(4000)
  expect(g.page.text()).toContain('Practice, not ranked')
  press(g, 'From the start (ranked)')
  await g.run(1500)
  expect(starts(g)).toEqual([{ t: 'runStart', carried: true }, { t: 'runStart' }])
  expect(tray()).toBe(1)
  expect(g.errors).toEqual([])
  g.page.close()
}, 60_000)

test('a game that cannot begin a run with what is saved says so, and one that breaks in the run closes it', async () => {
  const manifest = JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/dash/manifest.json'), 'utf8')) as Record<string, unknown>
  for (const [where, expected] of [['startRun', [{ t: 'stuck' }]], ['update', [{ t: 'runStart', carried: true }, expect.objectContaining({ t: 'runEnd', score: 0, broken: true })]]] as const) {
    const main = `import game from '../games/templates/dash/main.js'
      let save
      export default { ...game, setup(ctx) { save = ctx.save({ start: { level: 1 } }) }, ${where}(ctx) { if (save.start.level > 5) throw new Error('No such level'); }, ${where === 'update' ? 'startRun() {}' : 'update() {}'}, bot: undefined, idle: undefined }`
    const g = await alone(await build({ main, manifest }), { bot: false, setup: { save: T({ level: 9 }) } })
    await g.run(500)
    press(g, 'Continue')
    await g.run(3000)
    expect([where, g.said.filter((m) => ['stuck', 'runStart', 'runEnd'].includes(m.t))]).toEqual([where, expected])
    expect(g.errors.join()).toContain('No such level')
    g.page.close()
  }
}, 60_000)

test('Dash: the multiplier of earlier runs only comes with "Continue"', async () => {
  const save = T({ sets: 2, goals: {} }, { best: 500, hints: [] })
  for (const [words, times] of [['Continue', 3], ['From the start (ranked)', 1]] as const) {
    const g = await open('dash', save, { bot: false })
    await g.run(500)
    press(g, words)
    await g.run(2000)
    const text = g.page.text()
    expect([words, text.includes(`x${times}`)]).toEqual([words, true])
    expect(g.errors).toEqual([])
    g.page.close()
  }
}, 60_000)

// ---- Blocks: what somebody builds in peace is his, and a run that counts has the untouched island -----------

interface World { size: [number, number, number]; get(x: number, y: number, z: number): string | null; set(x: number, y: number, z: number, b: string | null, meta?: number): unknown; save(): number[]; pack(): string; cellAt(p: unknown): [number, number, number]; start: { at: unknown } }
const blocks = (change: (m: Record<string, unknown>) => Record<string, unknown> = (m) => m) => build({
  manifest: change(JSON.parse(readFileSync(path.join(import.meta.dirname, '../games/templates/blocks/manifest.json'), 'utf8'))),
  main: `import { BlockWorld } from '@ploot/engine'
    import game from '../games/templates/blocks/main.js'
    const { load } = BlockWorld.prototype, { setup } = game
    let ctx
    BlockWorld.prototype.load = function (e) { ctx.lab = this; return load.call(this, e) }
    export default Object.assign(game, { setup(c) { ctx = c; return setup.call(game, c) } })`,
})
const worldOf = (g: Alone) => (g.ctx as unknown as { lab: World }).lab
const PEACE = 'Build in peace'

test('Blocks: a house is there again next time, and no ranked run ever sees it', async () => {
  const visit = async (save: string | null, more: AloneOptions = {}) => { const g = await alone(await blocks(), { bot: false, ...more, setup: { save } }); await g.run(500); return g }
  const g = await visit(null)
  press(g, PEACE)
  await g.run(1000)
  const world = worldOf(g), [x, y, z] = world.cellAt(world.start.at)
  expect(world.save()).toEqual([])
  // Walls around the start, a torch, and a tunnel.
  const mine: [number, number, number, string | null][] = []
  for (let i = -3; i <= 3; i++) for (let j = 0; j < 3; j++) mine.push([x + i, y + j, z - 4, 'brick'], [x + i, y + j, z + 4, 'glass'])
  mine.push([x, y, z - 2, 'torch'])
  for (let i = 0; i < 12; i++) mine.push([x + 5 + i, y - 4, z, null])
  for (const [a, b, c, what] of mine) world.set(a, b, c, what)
  // Nobody ends this run: the page is hidden, and that is enough.
  g.page.hide(true)
  await g.run(300)
  const text = saves(g).at(-1)!
  expect(saveProblem(text)).toBeNull()
  expect(starts(g)).toEqual([{ t: 'runStart' }])
  expect(g.errors).toEqual([])
  g.page.close()

  const next = await visit(text)
  // Building in peace is no head start, so the title offers no "Continue".
  expect(next.page.text()).not.toContain('Continue')
  press(next, 'Play')
  await next.run(1500)
  const w = worldOf(next)
  expect(w.save()).toEqual([])
  // Somebody digs in a run that counts.
  for (let i = 0; i < 8; i++) w.set(x + 8, y - 2 - i, z + 8, null)
  next.ctx.run.end({ title: 'Over' })
  await next.run(4000)
  // The second one begins with the untouched land as well.
  press(next, 'Play again')
  await next.run(1500)
  expect(w.save()).toEqual([])
  next.ctx.run.end({ title: 'Over' })
  await next.run(4000)
  expect(saves(next).filter((s) => JSON.parse(s).keep.peace !== JSON.parse(text).keep.peace)).toEqual([])
  // And the house still stands where it was.
  press(next, PEACE)
  await next.run(1000)
  for (const [a, b, c, what] of mine) expect([a, b, c, w.get(a, b, c)]).toEqual([a, b, c, what])
  expect(w.save().length).toBe(mine.length * 2)
  expect(next.errors).toEqual([])
  next.page.close()
}, 120_000)

test('Blocks: a run from the start is the same with a full world of his own and without one', async () => {
  const g = await alone(await blocks(), { bot: false, setup: { save: null } })
  await g.run(300); press(g, PEACE); await g.run(500)
  const w = worldOf(g), [x, y, z] = w.cellAt(w.start.at)
  for (let i = 0; i < 40; i++) for (let j = 0; j < 40; j++) w.set(x + i - 20, y + 3, z + j - 20, 'plank')
  g.ctx.run.end({ title: 'Over' }); await g.run(3000)
  const text = saves(g).at(-1)!
  g.page.close()
  const run = async (save: string | null) => {
    const r = await alone(await blocks(), { seed: 5, setup: { save } }), out: string[] = []
    for (let i = 0; i < 20; i++) { await r.run(1000); out.push(trace(r.ctx)) }
    expect(r.errors).toEqual([]); r.page.close()
    return out
  }
  expect(await run(text)).toEqual(await run(null))
}, 120_000)

test('Blocks: a world from another land, a broken one, and one that is too large', async () => {
  for (const peace of ['1;160x64x160;8;x;stone;AAAAA', '1;9x9x9;7;x;stone;AAAA', '1;160x64x160;7;x;stone;____________', 'x', ';;;;;', '1;160x64x160;7;y;gone_block:3;gAAhBA']) {
    const g = await alone(await blocks(), { bot: false, setup: { save: T({}, { peace }) } })
    await g.run(300); press(g, PEACE); await g.run(1500)
    expect([peace, worldOf(g).save(), g.errors]).toEqual([peace, [], []])
    g.page.close()
  }
  const g = await alone(await blocks(), { bot: false, setup: { save: null } })
  await g.run(300); press(g, PEACE); await g.run(500)
  const w = worldOf(g), kinds = ['brick', 'plank', 'glass', 'wool', 'stone', 'sand', 'ice', 'cobble']
  w.set(10, 40, 10, 'brick'); g.page.hide(true); await g.run(300); g.page.hide(false)
  const small = saves(g).at(-1)!
  // Single blocks everywhere, the worst there is.
  let r = 1
  const dice = (n: number) => (r = (r * 48271) % 2147483647) % n
  for (let i = 0; i < 20_000; i++) w.set(5 + dice(150), 38 + dice(24), 5 + dice(150), kinds[dice(8)]!)
  g.page.hide(true); await g.run(300)
  expect(saves(g).at(-1)).toBe(small)
  expect(g.page.text()).toContain('Build in peace is full')
  expect(g.errors).toEqual([])
  g.page.close()
}, 120_000)
