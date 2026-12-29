import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { SAVE_BYTES, saveProblem } from '../src/lib/saves'
import { manifestSchema } from '../src/lib/types'
import { ECONOMY, MANIFEST, sandbox } from './builder-helpers'

// A build that keeps something for its players: read before it runs, and opened again with a save of its own, with the one
// the live version writes, and with one that somebody has edited. A real browser, a tiny stand-in engine.

const project = process.cwd()
const root = sandbox({ AI_MODE: 'demo', BROWSERS_AT_ONCE: '1' })
for (const at of ['public/engine/v1', 'engine-test/v1']) mkdirSync(path.join(root, at), { recursive: true })
for (const at of ['public/engine/v1', 'engine-test/v1']) writeFileSync(path.join(root, at, 'engine.js'), `
const post = (m) => parent.postMessage(m, '*')
export const defineGame = (g) => g
export async function boot(load) {
  const game = (await load()).default, on = new URLSearchParams(location.search).get('goon') === '1'
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.width = innerWidth; canvas.height = innerHeight
  const c = canvas.getContext('2d')
  addEventListener('message', ({ data: m }) => {
    if (m.t !== 'setup') return
    const had = m.save ? JSON.parse(m.save) : { start: {}, keep: {} }, save = { start: { level: 1, ...had.start }, keep: { best: 0, ...had.keep } }
    post({ t: 'ready', v: 1 }); post({ t: 'save', text: JSON.stringify(save) })
    setTimeout(() => { post({ t: 'runStart', ...(on && { carried: true }) }); try { game.play(save.start.level, on); post({ t: 'save', text: JSON.stringify(save) }) } catch (e) { post({ t: 'error', message: e.message, stack: String(e.stack), phase: 'update' }) } }, 100)
  })
  post({ t: 'hello', v: 1 })
  setInterval(() => post({ t: 'perf', fps: 60, low: 40, drawCalls: 12, triangles: 3400 }), 300)
  const loop = () => { requestAnimationFrame(loop); for (let i = 0; i < 40; i++) { c.fillStyle = 'hsl(' + (i * 40) + ' 70% 50%)'; c.fillRect((i % 8) * canvas.width / 8, Math.floor(i / 8) * canvas.height / 5, canvas.width / 8, canvas.height / 5) } }
  loop()
}
`)
const W = await import('../src/lib/server/ai/wiring')
const D = await import('../src/lib/server/db')
const { describeSave, savesToTry } = await import('../src/lib/server/ai/saves-tried')
const { describeReport, isFull, playtest } = await import('../src/lib/server/ai/playtest')
const { build } = await import('../src/lib/server/ai/versions')
const { browsersAtOnce } = await import('../src/lib/server/ai/browser-state')
const { errand } = await import('../src/lib/server/ai/places')
const { places } = await import('../src/lib/server/ai/stage')
afterAll(() => D.db().close())

describe('read before it runs', () => {
  const about = async (code: string) => W.unwired(manifestSchema.parse(MANIFEST), await W.plainCode(code))
  test.each([
    `const s = ctx.save({ start: { level: 1, unlocked: {} }, keep: { bestWave: 0, knowsDash: false } })`,
    `const { save } = ctx; const s = save({ keep: { stars: {}, lastLevel: 1, skin: 'red' } })`,
    `class A { constructor(ctx) { this.ctx = ctx; this.s = this.ctx.save({ start: { land: '' } }, () => { this.s.start.land = w.pack() }) } }`,
    `const s = ctx.save({ keep: {} })`, `const s = ctx.save({ start: { goals: { coins: 2 } } })`,
    // A canvas, a world of blocks and a name of somebody else.
    `const ctx = c.getContext('2d'); ctx.save(); ctx.save(); ctx.restore(); world.save(); game.save({ level: 1 })`,
    `// ctx.save({ keep: { level: 1 } })`,
  ])('fine: %s', async (code) => expect(await about(code)).toEqual([]))
  test.each([
    [`ctx.save({ start: { a: 1 } }); ctx.save({ keep: { b: 1 } })`, 'more than one place'],
    [`const d = { start: {} }; ctx.save(d)`, 'right into the call'], [`ctx.save({ start: DEFAULTS })`, 'right into the call'], [`ctx.save({ start: {}, more: {} })`, 'right into the call'], [`ctx.save({ ...a })`, 'right into the call'],
    [`ctx.save({ keep: { level: 1 } })`, '"level" in keep'], [`ctx.save({ keep: { maxWave: 1 } })`, '"maxWave" in keep'], [`ctx.save({ keep: { 'unlocked_swords': [], stars: 0 } })`, '"unlocked_swords" in keep'], [`ctx.save({ keep: { me: { gold: 5, name: '' } } })`, '"gold" in keep'],
    [`ctx.save({ start: { coins: 5 } })`, '"coins" in start'], [`ctx.save({ keep: { myTier: '' } })`, '"myTier" in keep'],
  ])('refused: %s', async (code, why) => expect(String(await about(code))).toContain(why))
  test('all finished games pass', async () => {
    for (const id of readdirSync(path.join(project, 'games/templates'))) {
      const dir = path.join(project, 'games/templates', id), files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.js'))
      const code = (await Promise.all(files.map((f) => W.plainCode(readFileSync(path.join(dir, f), 'utf8'))))).join('\n')
      expect([id, W.unwired(manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'))), code)]).toEqual([id, []])
    }
  })
})

describe('the saves it is tried with', () => {
  const own = JSON.stringify({ start: { level: 3, gate: 0, name: 'ada', open: false, list: [1, 'a'], deep: { a: 2 } }, keep: { best: 0 } })
  test('its own, an edited one of the same kinds, and that of the live version', () => {
    const [first, second, ...more] = savesToTry('nobody', own)
    expect([first!.save, more]).toEqual([own, []])
    expect(saveProblem(second!.save)).toBeNull()
    const kinds = (v: unknown): unknown => (Array.isArray(v) ? 'list' : typeof v === 'object' ? Object.fromEntries(Object.entries(v!).filter(([k]) => k !== 'nobody').map(([k, x]) => [k, kinds(x)])) : typeof v)
    expect(kinds(JSON.parse(second!.save))).toEqual(kinds(JSON.parse(own)))
    expect(JSON.parse(second!.save).start).toMatchObject({ level: 999_999, gate: 7.5, open: true })

    D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, created_at, version_n) VALUES('g','g','live','','racer','claude','G','G','','','{}','c','t',1,1,2)`)
    const live = JSON.stringify({ start: { level: 9 }, keep: {} })
    const put = (n: number, playtest: unknown) => D.run(`INSERT INTO versions(game_id, n, status, notes, playtest, created_at) VALUES('g',?,'live','',?,1)`, n, playtest === null ? null : JSON.stringify(playtest))
    put(1, { save: own }); put(2, { save: live })
    expect(savesToTry('g', own).map((s) => s.save)).toEqual([own, live, second!.save])
    for (const odd of [null, {}, { save: 5 }, { save: '[]' }, { save: own }]) { D.run('DELETE FROM versions WHERE n = 2'); put(2, odd); expect(savesToTry('g', own)).toHaveLength(2) }
    // One that is full already cannot get any larger.
    const full = JSON.stringify({ start: { l: Array.from({ length: 16_000 }, () => 1) }, keep: {} })
    expect(full.length).toBeLessThan(SAVE_BYTES)
    expect(savesToTry('nobody', full).map((s) => s.save)).toEqual([full])
  })
  test('the builder is asked about it every time', () => {
    expect(describeSave(own)).toMatch(/in start level, gate, name.*in keep best\. .*fair/)
  })
})

describe('opened again', () => {
  let n = 0
  async function test_(play: string) {
    const src = path.join(root, `s${++n}`), out = path.join(root, `o${n}`)
    mkdirSync(src, { recursive: true })
    writeFileSync(path.join(src, 'manifest.json'), JSON.stringify(MANIFEST))
    writeFileSync(path.join(src, 'main.js'), `import { defineGame } from '@ploot/engine'\nexport default defineGame({ play(level, on) { ${play} } })`)
    const b = await build(src, out, 'fixture')
    if ('problems' in b) throw new Error(JSON.stringify(b.problems))
    return (await playtest('fixture', out, { economy: ECONOMY, symbol: 'TEST', seconds: 2 })).report
  }
  test('one that can take it passes, and what it saved is kept for the next version', async () => {
    const r = await test_('')
    expect([r.ok, r.reasons]).toEqual([true, []])
    expect(JSON.parse(r.save!)).toEqual({ start: { level: 1 }, keep: { best: 0 } })
    expect(describeReport(r)).toContain('kept for a player: in start level, in keep best')
  }, 60_000)
  test('what the quick test leaves out can be done alone after it, and nobody plays the rest again', async () => {
    await test_('')
    const out = path.join(root, `o${n}`), o = { economy: ECONOMY, symbol: 'TEST', seconds: 2 }
    const quick = await playtest('fixture', out, { ...o, twice: true, quick: true })
    expect([quick.report.ok, isFull(quick.report)]).toEqual([true, false])
    const rest = await playtest('fixture', out, { ...o, twice: true, after: quick })
    expect(rest.report).toEqual({ ...quick.report, again: rest.report.again })
    expect(isFull(rest.report)).toBe(true)
    expect(isFull(quick.report)).toBe(false)
    expect(rest.screenshot).toBe(quick.screenshot)
  }, 180_000)
  test('two builds that share one browser do not wait for each other for ever', async () => {
    await test_('')
    const out = path.join(root, `o${n}`), o = { economy: ECONOMY, symbol: 'TEST', seconds: 2 }
    expect(browsersAtOnce()).toBe(1)
    const quick = () => playtest('fixture', out, { ...o, quick: true })
    // The first version gives its place away between the two halves of its test, and the other build stands behind it.
    const [first, other] = await Promise.all([errand('first', async () => playtest('fixture', out, { ...o, twice: true, after: await quick() })), errand('build', async () => [await quick(), await quick()])])
    expect([first, ...other].map((r) => [r.report.ok, isFull(r.report)])).toEqual([[true, true], [true, false], [true, false]])
    expect(places.busy()).toBe(0)
  }, 300_000)
  test('one that breaks with progress does not', async () => {
    const own = await test_(`if (on) throw new Error('No level ' + level)`)
    expect(own.ok).toBe(false)
    expect(own.reasons).toEqual(['Opened again with what it has saved itself: Error (update): No level 1'])
    const odd = await test_(`if (!['a', 'b'][level]) throw new Error('No level ' + level)`)
    expect(odd.reasons).toEqual([expect.stringMatching(/^Opened again with a save that somebody has edited\..*No level 999999$/)])
  }, 90_000)
})
