import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, expect, test } from 'vitest'
import type { PlaytestOptions } from '../src/lib/server/ai/playtest'
import { settingsSchema, type Economy, type SpotInfo } from '../src/lib/types'
import { ECONOMY, MANIFEST, sandbox } from './builder-helpers'

// Real browser, tiny stand-in engine. Shows that the playtest tells good builds
// from broken ones and that a build cannot reach anything outside the test.

const root = sandbox({ AI_MODE: 'demo' })
mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true })
writeFileSync(path.join(root, 'public/engine/v1/engine.js'), `
const post = (m) => parent.postMessage(m, '*')
export const defineGame = (g) => g
export async function boot(load) {
  let game
  try { game = (await load()).default } catch (e) { post({ t: 'error', message: e.message, stack: String(e.stack), phase: 'load' }); throw e }
  const canvas = document.body.appendChild(document.createElement('canvas'))
  canvas.className = 'cg-canvas'; canvas.width = innerWidth; canvas.height = innerHeight
  const ctx = canvas.getContext('2d')
  if (game.silent) return
  let player
  addEventListener('message', (e) => { if (e.data.t === 'init' || e.data.t === 'player') { player = e.data.player; game.player?.(player, e.data) } })
  addEventListener('error', (e) => post({ t: 'error', message: e.message, stack: String(e.error?.stack ?? ''), phase: 'update' }))
  post({ t: 'hello', v: 1 })
  const told = { setup: null, rules: [] }
  document.body.className = 'cg'
  addEventListener('message', ({ data: m }) => {
    if (m.t === 'setup') { told.setup = m; game.set?.(m) }
    if (m.t === 'try') { told.rules.push(m.ruleId); document.body.dataset.rules = told.rules.map((id) => id + ':1').join(' '); game.rule?.(m.ruleId, told.setup) }
  })
  post({ t: 'ready', v: 1 })
  if (!game.noRun) setTimeout(() => post({ t: 'runStart' }), 100)
  if (game.score) setTimeout(() => post({ t: 'runEnd', score: game.score, durationMs: 1000 }), 400)
  setInterval(() => post({ t: 'perf', fps: game.fps ?? 60, low: 40, drawCalls: 12, triangles: 3400 }), 300)
  addEventListener('keydown', () => { canvas.dataset.keys = '1' })
  // The real engine gives everybody else their frame before it draws, and a drawn canvas is empty again after the picture was shown.
  const raf = requestAnimationFrame.bind(window), early = []
  if (game.early) window.requestAnimationFrame = (f) => early.push(f)
  const loop = (t) => { raf(loop); if (game.early) { canvas.width = innerWidth; early.splice(0).forEach((f) => f(t)) } game.draw?.(ctx, canvas, t, player) }
  raf(loop)
}
export const buy = (id) => post({ t: 'buy', requestId: 'r1', itemId: id })
export const pack = (id) => post({ t: 'spot', spotId: id })
`)
// The same for blocky games, and nothing for realistic ones.
writeFileSync(path.join(root, 'public/engine/v1/engine-blocky.js'), `${readFileSync(path.join(root, 'public/engine/v1/engine.js'), 'utf8')}\nexport const blockWorld = () => 'blocks'\n`)
// The tests play on the engine with the test player, which lies outside of public/.
cpSync(path.join(root, 'public/engine'), path.join(root, 'engine-test'), { recursive: true })
const { describeReport, playtest, readyMsOf } = await import('../src/lib/server/ai/playtest')
const { build } = await import('../src/lib/server/ai/versions')

const PAINT = `draw(c, v, t) { for (let i = 0; i < 40; i++) { c.fillStyle = 'hsl(' + (i * 40) + ' 70% 50%)'; c.fillRect((i % 8) * v.width / 8, Math.floor(i / 8) * v.height / 5, v.width / 8, v.height / 5) } }`
let outside: { url: string; hits: string[]; close(): void }
beforeAll(async () => {
  const hits: string[] = []
  const s = createServer((req, res) => { hits.push(req.url!); res.setHeader('access-control-allow-origin', '*').end('ok') })
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r))
  outside = { url: `127.0.0.1:${(s.address() as AddressInfo).port}`, hits, close: () => s.close() }
})
afterAll(() => outside.close())

const play = async (name: string, body: string, seconds = 3, spots: SpotInfo[] = [], more: PlaytestOptions = {}, look?: string) => {
  const src = path.join(root, name)
  mkdirSync(src, { recursive: true })
  writeFileSync(path.join(src, 'manifest.json'), JSON.stringify({ ...MANIFEST, ...(look && { look }) }))
  writeFileSync(path.join(src, 'main.js'), body)
  const out = `${src}-out`
  const b = await build(src, out, 'fixture')
  if ('problems' in b) throw new Error(b.problems)
  return playtest('fixture', out, { economy: ECONOMY, symbol: 'TEST', seconds, spots, ...more })
}
const game = (fields: string) => `import { defineGame, buy, pack } from '@ploot/engine'\nexport default defineGame({ ${fields} })`

test.concurrent('a picture that is drawn after everybody else had their frame is seen', async () => {
  const { report } = await play('early', game(`early: true, ${PAINT}`))
  expect(report.reasons).toEqual([])
}, 120_000)

test.concurrent('a larger canvas of the game itself, like the dark tube of a rifle\'s glass, is not taken for the picture', async () => {
  const { report } = await play('glass', game(`draw(c, v, t) { if (!this.tube) { const x = this.tube = document.createElement('canvas'); x.width = v.width * 1.5; x.height = v.height * 1.5; x.style.display = 'none'; x.getContext('2d').fillRect(0, 0, x.width, x.height); document.body.append(x) } for (let i = 0; i < 40; i++) { c.fillStyle = 'hsl(' + (i * 40) + ' 70% 50%)'; c.fillRect((i % 8) * v.width / 8, Math.floor(i / 8) * v.height / 5, v.width / 8, v.height / 5) } }`))
  expect(report.reasons).toEqual([]); expect(report.blank).toBe(false)
}, 120_000)

test.concurrent('a working game passes, with frame rate, a run and a screenshot', async () => {
  const { report, screenshot } = await play('good', game(`${PAINT}, player(p) { if (p.inventory['sharp-rounds']) buy('sharp-rounds') }`), 6)
  expect(report.reasons).toEqual([])
  expect(report).toMatchObject({ ok: true, runStarted: true, blank: false, fps: { average: 60, low: 40 }, drawCalls: 12, triangles: 3400 })
  expect(report.readyMs).toBeLessThan(15_000)
  const { default: sharp } = await import('sharp')
  expect(await sharp(screenshot!).metadata()).toMatchObject({ format: 'jpeg', width: 960, height: 540 })
}, 120_000)

test.concurrent('each look is played on its own engine, and a missing engine is not the fault of the game', async () => {
  const blocks = `import { blockWorld, defineGame } from '@ploot/engine'\nexport default defineGame({ ${PAINT}, name: blockWorld() })`
  const [blocky, soft] = await Promise.all([play('blocky', blocks, 3, [], {}, 'blocky'), play('softblocks', blocks)])
  expect(blocky.report.reasons).toEqual([])
  expect(soft.report.errors[0]!.message).toContain("does not provide an export named 'blockWorld'")
  await expect(play('real', game(PAINT), 3, [], {}, 'real')).rejects.toThrow(/engine-real\.js is missing.*npm run engine/)
}, 120_000)

test.concurrent('pack spots: the game never hears which pack, stands are judged, and a game may not open one by itself', async () => {
  const spots: SpotInfo[] = [{ id: 'corner', place: 'menu', title: 'Card corner', line: '' }, { id: 'hut', place: 'world', title: 'Card hut', line: '' }, { id: 'pier', place: 'world', title: 'Card pier', line: '' }, { id: 'barn', place: 'world', title: 'Card barn', line: '' }]
  // The menu asks before the run starts, and puts what it knows into a crash report.
  const menu = `noRun: true, player(p, m) {
    if (this.on) return
    this.on = true
    document.body.className = 'cg'; document.body.dataset.spots = 'hut:ok pier:floating'
    pack('corner')
    throw new Error(m.spots.map((s) => s.id + ' ' + s.pack).join())
  }`
  const [asks, alone, unknown] = await Promise.all([
    play('asks', game(`${PAINT}, ${menu}`), 3, spots),
    play('alone', game(`${PAINT}, player() { setTimeout(() => pack('corner'), 900) }`), 3, spots),
    play('nospot', game(`${PAINT}, player() { pack('attic') }`), 3, spots),
  ])
  expect(asks.report.errors.map((e) => e.message)).toContain('corner undefined,hut undefined,pier undefined,barn undefined')
  expect(asks.report.stands).toEqual([{ id: 'hut', state: 'ok' }, { id: 'pier', state: 'floating' }, { id: 'barn', state: 'missing' }])
  expect(describeReport(asks.report)).toMatch(/pack spot hut: stands in the world, and a player.*\npack spot pier: its stand is not on the floor.*\npack spot barn: has no stand yet/)
  expect(alone.report).toMatchObject({ ok: false })
  expect(alone.report.reasons.join()).toContain('opened a pack spot by itself')
  expect(unknown.report.reasons.join()).toContain('does not exist: attic')
}, 120_000)

test.concurrent('plays with what the creator has set, and carries out every rule that is built once', async () => {
  const rule = (id: string, o: object = {}) => ({ id, on: true, when: { on: 'start' }, who: { tier: 'player' }, then: [{ do: 'points', points: 1 }], limit: { times: 1, per: 'run' }, ...o })
  const rules = [rule('one'), rule('two'), rule('off', { on: false }), rule('waits', { then: [{ do: 'words', text: 'a whale swims by' }] })]
  const o = { economy: { ...ECONOMY, rules } as unknown as Economy, settings: settingsSchema.parse({ dials: { enemySpeed: 9 }, minutes: 2, look: { weather: 'rain' } }) }
  const [good, crash] = await Promise.all([
    play('ruled', game(`${PAINT}, set(m) { if (m.dials.enemySpeed !== 9 || m.minutes !== 2 || m.look.weather !== 'rain') throw new Error('Wrong settings') }`), 6, [], o),
    play('badrule', game(`${PAINT}, rule(id) { if (id === 'two') throw new Error('No whale here') }`), 6, [], o),
  ])
  expect(good.report.reasons).toEqual([])
  expect(good.report).toMatchObject({ rules: ['one', 'two'], waiting: ['waits'] })
  expect(describeReport(good.report)).toContain('does not carry out yet: waits')
  expect(crash.report.reasons.join()).toContain('No whale here')
}, 120_000)

test.concurrent('fails a crash, a blank screen, a missing run, a cheating score and a slideshow', async () => {
  const [crash, blank, noRun, score, slow, unknown] = await Promise.all([
    play('crash', game(`draw() { undefined.x }`)), play('blank', game(`draw(c, v) { c.fillStyle = '#123'; c.fillRect(0, 0, v.width, v.height) }`)),
    play('norun', game(`noRun: true, ${PAINT}`)), play('score', game(`score: 999999, ${PAINT}`)), play('slow', game(`fps: 3, ${PAINT}`)),
    play('unknown', game(`${PAINT}, player() { buy('free-money') }`)),
  ])
  expect(crash.report.ok).toBe(false)
  expect(crash.report.errors[0]!.message).toMatch(/undefined/)
  expect(crash.report.errors[0]!.count).toBeGreaterThan(3)
  expect(blank.report.reasons).toEqual(['The screen is blank or one flat colour.'])
  expect(noRun.report.reasons.join()).toContain('No run ever started')
  expect(score.report.reasons.join()).toContain('above the scoring limits')
  expect(slow.report.reasons.join()).toContain('3.0 frames per second')
  expect(unknown.report.reasons.join()).toContain('item that does not exist')
}, 120_000)

// How few pictures a second are too few is in between-slow.test.ts: without a graphics card no number is, in any look.
test('a realistic game has more time to get ready', () => {
  expect([readyMsOf('real'), readyMsOf('soft'), readyMsOf()]).toEqual([45_000, 15_000, 15_000])
})

test.concurrent('fails a game that never gets ready or freezes, and always comes back', async () => {
  const [silent, load, frozen] = await Promise.all([
    play('silent', game(`silent: true`)), play('load', `import { defineGame } from '@ploot/engine'\nthrow new Error('broken at load')\nexport default defineGame({})`),
    play('frozen', game(`draw(c, v, t) { if (t > 1500) for (;;) {} }`)),
  ])
  expect(silent.report.reasons.join()).toContain('did not become ready within 15 seconds')
  expect(load.report.reasons.join()).toContain('broken at load')
  expect(frozen.report.ok).toBe(false)
}, 120_000)

test.concurrent('a build that hides from the scan still cannot reach the network or the page around it', async () => {
  // Written straight to the output folder, as if the scan had been fooled.
  const dir = path.join(root, 'hostile')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(MANIFEST))
  writeFileSync(path.join(dir, 'main.js'), `import { defineGame } from '@ploot/engine'
    const say = (m) => parent.postMessage({ t: 'error', message: m, stack: '', phase: 'event' }, '*')
    const host = '${outside.url}'
    fetch('http://' + host + '/fetch').then(() => say('LEAK fetch'), () => {})
    new Image().src = 'http://' + host + '/image'
    try { const w = new WebSocket('ws://' + host + '/ws'); w.onopen = () => say('LEAK ws') } catch {}
    navigator.sendBeacon('http://' + host + '/beacon', 'x')
    const f = document.createElement('iframe'); f.src = 'http://' + host + '/frame'; document.documentElement.append(f)
    fetch('https://example.com/').then(() => say('LEAK internet'), () => {})
    try { parent.document.title; say('LEAK parent') } catch {}
    try { localStorage.x = 1; say('LEAK storage') } catch {}
    try { (0, eval)('1'); say('LEAK eval') } catch {}
    try { top.location = 'http://' + host + '/navigate' } catch {}
    export default defineGame({ ${PAINT} })`)
  const { report } = await playtest('fixture', dir, { economy: ECONOMY, symbol: 'TEST', seconds: 4 })
  expect(report.errors.filter((e) => e.message.includes('LEAK'))).toEqual([])
  expect(outside.hits).toEqual([])
  expect(report.blocked.length).toBeGreaterThan(0)
}, 120_000)
