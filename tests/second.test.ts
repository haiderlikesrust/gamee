import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { beforeAll, describe, expect, test, vi } from 'vitest'
import type { BuildContext } from '../src/lib/server/ai/builder'
import { mixName } from '../src/lib/mix'
import { manifestSchema, TEMPLATE_IDS, type Manifest, type TemplateId } from '../src/lib/types'

// What the builder is given of the second game of a mix, on our real games: what it brings, its files through one tool
// with a limit, and what counts as a proof. No browser and no model.

vi.stubEnv('DATA_DIR', mkdtempSync(path.join(tmpdir(), 'ploot-second-')))
vi.stubEnv('CHAIN_MODE', 'demo'); vi.stubEnv('AI_MODE', 'demo')
const S = await import('../src/lib/server/ai/second')
const { systemPrompt } = await import('../src/lib/server/ai/prompts')
const { isOneGame } = await import('../src/lib/server/ai/mix-read')
beforeAll(async () => { (await import('../src/lib/server/db')).all('SELECT 1') })

const games = TEMPLATE_IDS.filter((t) => readdirSync('games/templates').includes(t))
const manifestOf = (t: string): Manifest => manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${t}/manifest.json`, 'utf8')))
const context = (template: string, second: string | null, milestone: string | null = 'core', kind = 'milestone') => ({
  game: { id: 'nobody', template, second }, job: { kind, milestone }, from: 1,
  ws: { root: path.resolve('games/templates', template), original: manifestOf(template), ...(milestone === 'playable' && { readRoom: 24_000 }) },
}) as unknown as BuildContext
const pairs = games.flatMap((a) => games.filter((b) => b !== a).map((b) => [a, b] as [TemplateId, TemplateId]))

describe('what is said about each game is true', () => {
  test.each(games)('%s: its files, its moments and its name', (t) => {
    const b = S.BRINGS[t]!, m = manifestOf(t)
    expect(b.files.filter((f) => !readdirSync(`games/templates/${t}`).includes(f))).toEqual([])
    expect(b.prove.filter((k) => !m.moments.some((x) => x.key === k))).toEqual([])
    expect(b.what).toHaveLength(3)
    expect(mixName(t).part).not.toBe('the second game')
  })
  test('every pair has a moment that only the second game has', () => {
    for (const [a, b] of pairs) {
      const s = S.secondOf({ template: a, second: b })!, own = manifestOf(a).moments.map((x) => x.key)
      // Two games of the same kind have nearly the same moments. No prompt and no model can mix them, so nothing has to be proven.
      if (s.prove.length < 2) expect([[a, b].sort(), isOneGame(a, b)]).toEqual([[expect.stringMatching(/^(?:bikerace|boatrace|motorsport|gunrace|planerace)$/), expect.stringMatching(/^(?:racer|motorsport|gunrace|planerace|boatrace)$/)], true])
      else expect(s.prove.length, `${a} with ${b}`).toBeGreaterThan(1)
      expect(s.prove.filter((k) => own.includes(k)), `${a} with ${b}`).toEqual([])
    }
  })
})

test('a game that is no mix gets nothing: no part, no tool, no line, no room', () => {
  for (const t of games) for (const second of [null, t, 'nothing-we-know', '../fps']) for (const [m, kind] of [['playable', 'milestone'], ['core', 'milestone'], [null, 'request'], [null, 'autofix']] as const) {
    const c = context(t, second, m, kind)
    expect([S.secondPart(c, true), S.secondPart(c, false), S.secondTools(c), S.secondLine(c), S.secondRoom(c, false).left, S.secondMissing(c, { moments: [] } as never), S.secondSeen(c, { moments: [] } as never)]).toEqual([[], [], [], null, 0, null, ''])
    expect(() => S.readSecond(c, { left: 9999 }, { file: 'main.js' })).toThrow('There is no tool')
  }
})

describe('the task', () => {
  test('is short for every pair, and says what to bring, how it is proven, where the files are and how much room is left', () => {
    for (const [a, b] of pairs) for (const m of ['playable', 'core']) {
      const c = context(a, b, m), text = S.secondPart(c, m === 'playable').join('\n')
      expect(text.length, `${a} with ${b}`).toBeLessThan(3400)
      for (const f of S.BRINGS[b]!.files) expect(text).toContain(`${f} (`)
      for (const k of S.secondOf({ template: a, second: b })!.prove) expect(text).toContain(`- ${k}: `)
      expect(text).toContain(S.SECOND_ID)
    }
    // The rules every build of a template starts with are the same with and without a second game.
    expect(systemPrompt('racer', true)).not.toContain('read_second')
  })
  test('another look is a pattern and no file to copy, and the calls that are not there are named', () => {
    const real = S.secondPart(context('racer', 'fps'), false)[0]!, soft = S.secondPart(context('runner', 'puzzle'), false)[0]!, back = S.secondPart(context('fps', 'racer'), false)[0]!
    expect(real).toMatch(/realistic look and this game keeps the soft one.*pattern and no file to copy/)
    expect(soft).not.toContain('no file to copy')
    // The realistic engine has every soft call.
    expect(back).toContain('no file to copy'); expect(back).not.toContain('never import them')
    // public/engine is built by "npm run engine", and a test must not need it.
    if (S.lacking('fps', 'soft').length) { expect(S.lacking('fps', 'soft')).toEqual(expect.arrayContaining(['gun', 'soldier', 'loadout'])); expect(S.lacking('puzzle', 'soft')).toEqual([]); expect(real).toContain('never import them') }
  })
  test('a main game that counts the words of the new moment among its own is told to let go of them', () => {
    expect(S.secondPart(context('runner', 'slasher'), false)[0]).toContain('The words "an enemy is beaten" stand in "also" of critter-bopped.')
    expect(S.secondPart(context('racer', 'slasher'), false)[0]).not.toContain('stand in "also"')
  })
  test('a repair hears about it in two lines and has no tool, and a wish is not asked to build it', () => {
    expect(S.secondPart(context('racer', 'fps', null, 'autofix'), true)[0]!.length).toBeLessThan(250)
    expect(S.secondTools(context('racer', 'fps', null, 'autofix'))).toEqual([])
    expect(S.secondPart(context('racer', 'fps', null, 'request'), true)[0]).toContain('do not build it in this job unless the job asks for it')
    expect(S.secondLine(context('racer', 'fps', null, 'request'))).toBeNull()
  })
})

describe('the tool', () => {
  const read = (c: BuildContext, room: { left: number }, args: Record<string, unknown>) => S.readSecond(c, room, args)
  test('a first build reads 12,000 characters, out of what it may read in all', () => {
    const c = context('racer', 'runner', 'playable'), room = S.secondRoom(c, true)
    expect(room.left).toBe(12_000)
    const a = read(c, room, { file: 'player.js' })
    expect(a).toMatch(/cut after line \d+ of \d+/)
    expect(a.length).toBeLessThan(12_300)
    expect(c.ws.readRoom! - room.left).toBe(12_000)
    expect(c.ws.readRoom).toBeGreaterThanOrEqual(12_000)
    // Nothing is left, whatever it asks for.
    room.left = 100
    for (const x of [{}, { find: 'jump' }, { file: 'moves.js' }]) expect(() => read(c, room, x)).toThrow('read all it can pay for')
    // And when the job has read its own files already, the second game gets no money of its own.
    const poor = context('racer', 'runner', 'playable'); poor.ws.readRoom = 1000
    expect(read(poor, S.secondRoom(poor, true), { file: 'player.js' }).length).toBeLessThan(1200)
  })
  test('the step that builds the second half reads 60,000 in all, 12,000 at once', () => {
    const c = context('racer', 'runner'), room = S.secondRoom(c, false)
    expect(room.left).toBe(60_000)
    let got = 0
    for (let i = 0; i < 50; i++) try { const t = read(c, room, { file: ['player.js', 'looks.js', 'others.js', 'match.js', 'course.js', 'pieces.js'][i % 6] }); got += t.length; expect(t.length).toBeLessThan(12_300) } catch (e) { expect((e as Error).message).toContain('read all it can pay for'); break }
    expect(got).toBeLessThan(62_000)
    expect(got).toBeGreaterThan(50_000)
    expect(S.secondRoom(context('racer', 'runner', 'core'), true).left).toBe(12_000)
    expect(S.secondRoom(context('racer', 'runner', null, 'request'), false).left).toBe(12_000)
  })
  test('finds lines, reads a part, lists the files', () => {
    const c = context('runner', 'puzzle'), room = S.secondRoom(c, false)
    expect(read(c, room, { find: 'line-made' })).toMatch(/game\.js:\d+: .*line-made/)
    expect(read(c, room, { find: 'line-made', file: 'grid.js' })).toBe('No matches.')
    expect(read(c, room, { file: 'game.js', from: 1, to: 2 }).split('\n')).toHaveLength(3)
    expect(read(c, room, {})).toMatch(/^bench\.js \(\d+ bytes\)[\s\S]*TEMPLATE\.md/)
    expect(read(c, room, { find: 'const' })).toMatch(/40 of \d+ lines/)
    expect(() => read(c, room, { file: 'game.js', from: 99_999 })).toThrow('has')
  })
  test('nothing but the second game can be read', () => {
    const c = context('runner', 'puzzle'), room = S.secondRoom(c, false)
    for (const file of ['../racer/kart.js', '../../../.env', '../../../src/lib/server/env.ts', '/etc/passwd', 'C:/Windows/win.ini', '..\\..\\ENGINE.md', '.env', 'kart.js', 'puzzle/../../racer/kart.js', './../runner/main.js', 7, null, ['main.js'], { a: 1 }]) expect(() => read(c, room, { file }), String(file)).toThrow()
    expect(room.left).toBe(60_000)
    for (const find of [7, {}, ' ', 'a']) expect(() => read(c, room, { find })).toThrow('at least 2')
  })
})

test('a proof is a moment of the second game, seen in a run and not at its start, listed, and rung by a new file that players get', async () => {
  const { bundle, writeBundle } = await import('../src/lib/server/ai/policy')
  const s = S.secondOf({ template: 'racer', second: 'fps' })!, dir = mkdtempSync(path.join(tmpdir(), 'ploot-proof-'))
  const m = { moments: [{ key: 'enemy-beaten', label: 'an enemy falls' }, { key: 'drift', label: 'a drift' }] } as unknown as Manifest
  const code = async (main: string, shots: string, names = 'fire') => {
    writeFileSync(path.join(dir, 'shots.js'), shots)
    writeFileSync(path.join(dir, 'main.js'), `import { defineGame } from '@ploot/engine'\nimport { ${names} } from './shots.js'\nexport default defineGame({ update(dt, ctx) { fire(ctx); ${main} } })\n`)
    const b = await bundle(dir), out = `${dir}-out`
    if ('errors' in b) throw new Error(JSON.stringify(b.errors))
    mkdirSync(out, { recursive: true }); writeBundle(out, b)
  }
  const seen = (key: string, ms = 4000) => S.provenIn('racer', s, `${dir}-out`, m, [{ key, ms }])
  await code('', `export const fire = (ctx) => { if (ctx.input.pressed('fire')) { ctx.moment('enemy-beaten'); ctx.moment('drift') } }`)
  expect(seen('enemy-beaten')).toEqual(['enemy-beaten'])
  // At the start of a run, a moment that the racer has itself, and one that is not in the manifest.
  expect([seen('enemy-beaten', 900), seen('drift'), seen('headshot')]).toEqual([[], [], []])
  // The key is there and nothing rings it.
  await code('', `export const fire = (ctx) => ctx.hud.toast('enemy-beaten')`)
  expect(seen('enemy-beaten')).toEqual([])
  // One more call in a file that the racer comes with: nothing new is in the game.
  await code(`ctx.moment('enemy-beaten')`, 'export const fire = () => {}')
  expect(seen('enemy-beaten')).toEqual([])
  // Rung by the test player alone, and that part is not in the file of the players.
  await code('', `export const fire = (ctx) => { if (ctx.bot.active) ctx.moment('enemy-beaten') }`)
  expect(seen('enemy-beaten')).toEqual([])
  // An old file rings it, and the new one only writes the word down.
  await code(`if (ctx.input.pressed('jump')) ctx.moment('enemy-beaten')`, `export const fire = (ctx) => ctx.hud.toast('enemy-beaten')`)
  expect(seen('enemy-beaten')).toEqual([])
  // Rung by the new file for a value that only the test player ever sets, in the game or beside it.
  await code('if (ctx.bot.active) go.now = 1', `export const go = { now: 0 }\nexport const fire = (ctx) => { if (go.now) ctx.moment('enemy-beaten') }`, 'fire, go')
  expect(seen('enemy-beaten')).toEqual([])
  await code('if (ctx.bot.active) let_go()', `let gone = false\nexport const let_go = () => { gone = true }\nexport const fire = (ctx) => { if (gone) ctx.moment('enemy-beaten') }`, 'fire, let_go')
  expect(seen('enemy-beaten')).toEqual([])
  // The same value set by a player as well is fine, and so is a name that is worked out in the new file.
  await code('if (ctx.bot.active) go.now = 1', `export const go = { now: 0 }\nexport const fire = (ctx) => { if (ctx.input.pressed('fire')) go.now = 1; if (go.now) ctx.moment('enemy-beaten') }`, 'fire, go')
  expect(seen('enemy-beaten')).toEqual(['enemy-beaten'])
  await code('', `const NAMES = { orc: 'enemy-beaten' }\nexport const fire = (ctx) => { if (ctx.input.pressed('fire')) ctx.moment(NAMES[ctx.kind]) }`)
  expect(seen('enemy-beaten')).toEqual(['enemy-beaten'])
  // What also rings at about that time for somebody who presses nothing comes from a clock. Much later it is another thing.
  const idle = (ms: number) => S.provenIn('racer', s, `${dir}-out`, m, [{ key: 'enemy-beaten', ms: 4000 }], [{ key: 'enemy-beaten', ms }])
  expect([idle(4100), idle(30_000)]).toEqual([[], ['enemy-beaten']])
})
