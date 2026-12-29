import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { settingsSchema } from '../src/lib/types'
import { ECONOMY, FakeRouter, MANIFEST, sandbox } from './builder-helpers'

// A mix from the words of its creator to what players get, with the real test player in a real browser. The model is
// scripted and the engine a small stand-in: a run starts with the greeting of the page, a moment is written down where the real one does it.

const root = sandbox({ DEMO_AI_LIMIT_USD: '1000' })
const templates = path.join(root, 'games/templates')
rmSync(templates, { recursive: true, force: true })
const PAINT = `for (let i = 0; i < 40; i++) { c.fillStyle = 'hsl(' + (i * 40) + ' 70% 50%)'; c.fillRect((i % 8) * v.width / 8, Math.floor(i / 8) * v.height / 5, v.width / 8, v.height / 5) }`
const MAIN = `import { defineGame } from '@ploot/engine'
import manifest from './manifest.json'
let ctx
export default defineGame({
  manifest,
  start(x) { ctx = x },
  update() {},
  draw(c, v) { ${PAINT} },
  bot(ctx) {},
})
`
for (const [id, key, label] of [['runner', 'camp-reached', 'a camp is reached'], ['slasher', 'enemy-beaten', 'an enemy is beaten']] as const) {
  mkdirSync(path.join(templates, id), { recursive: true })
  writeFileSync(path.join(templates, id, 'TEMPLATE.md'), `# ${id}\n\nGuides: models\n`)
  writeFileSync(path.join(templates, id, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id, moments: [{ key, label }] }, null, 2))
  writeFileSync(path.join(templates, id, 'main.js'), `${MAIN}export const gone = () => ctx.moment('${key}')\n`)
}
writeFileSync(path.join(templates, 'slasher/player.js'), '// THE SWORD FILE\nexport const reach = 2.5\n')
mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true })
writeFileSync(path.join(root, 'public/engine/v1/engine.js'), `
const post = (m) => parent.postMessage(m, '*')
export const defineGame = (g) => g
export async function boot(load) {
  let game
  try { game = (await load()).default } catch (e) { post({ t: 'error', message: e.message, stack: String(e.stack), phase: 'load' }); throw e }
  const canvas = document.body.appendChild(document.createElement('canvas')), rung = {}, down = new Set()
  canvas.width = innerWidth; canvas.height = innerHeight; document.body.className = 'cg'
  const c = canvas.getContext('2d')
  const ctx = {
    time: { now: 0 }, input: { pressed: (a) => down.has(a) }, bot: { active: true, press: (a) => down.add(a) },
    moment(key) { rung[key] = (rung[key] ?? 0) + 1; document.body.dataset.moments = Object.entries(rung).map(([k, n]) => k + ':' + n).join(' ') },
  }
  addEventListener('error', (e) => post({ t: 'error', message: e.message, stack: String(e.error?.stack ?? ''), phase: 'update' }))
  post({ t: 'hello', v: 1 }); post({ t: 'ready', v: 1 })
  let started = 0
  // As in the real engine: no run before the page around it has said who plays.
  addEventListener('message', (e) => { if (e.data.t === 'init' && !started) { started = performance.now(); post({ t: 'runStart' }); game.start?.(ctx) } })
  setInterval(() => post({ t: 'perf', fps: 60, low: 40, drawCalls: 12, triangles: 3400 }), 300)
  const loop = () => { requestAnimationFrame(loop); if (started) { ctx.time.now = (performance.now() - started) / 1000; game.bot?.(ctx); game.update?.(1 / 60, ctx); down.clear() } game.draw?.(c, canvas) }
  requestAnimationFrame(loop)
}
`)
cpSync(path.join(root, 'public/engine'), path.join(root, 'engine-test'), { recursive: true })
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const J = await import('../src/lib/server/ai/jobs')
const { runJob } = await import('../src/lib/server/ai/builder')
const { planFor } = await import('../src/lib/server/ai/plan')
const { secondIn } = await import('../src/lib/mix')

const router = new FakeRouter()
beforeAll(async () => { await router.start() })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; O.useFakeOpenRouter(router.url) })

const PROMPT = 'A jumping game mixed with a sword fighting game'
let n = 0
/** As a launch does it: the plan is read from the words, and its two games are kept. */
async function launched() {
  const plan = await planFor(PROMPT, { mayUseModel: false }), id = `real${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, settings, creator, treasury, target_usd, created_at, launched_at, second)
         VALUES(?,?,'live',?,?,'claude','Sky Blades','BLADE','','/uploads/logo.webp','/uploads/cover.webp',?,?,'creator','treasury',100000000,?,?,?)`,
    id, id, PROMPT, plan.template, JSON.stringify(ECONOMY), JSON.stringify(settingsSchema.parse({})), Date.now(), Date.now(), secondIn(plan.mix))
  await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 90_000_000, ref: `fee-${id}` })
  return id
}
type Call = [string, Record<string, unknown>]
/** The build of a model: a new file, wired into main.js and listed in the manifest. bot: what the test player does. */
const work = (sword: string, bot: string): Call[] => [
  ['read_second', { file: 'player.js' }],
  ['write_file', { path: 'sword.js', content: sword }],
  ['edit_file', { path: 'main.js', old: `import manifest from './manifest.json'\n`, new: `import manifest from './manifest.json'\nimport { sword } from './sword.js'\n` }],
  ['edit_file', { path: 'main.js', old: 'update() {}', new: 'update(dt, ctx) { sword(ctx) }' }],
  ['edit_file', { path: 'main.js', old: 'bot(ctx) {}', new: `bot(ctx) { ${bot} }` }],
  ['edit_file', { path: 'manifest.json', old: '"moments": [', new: '"moments": [\n    { "key": "enemy-beaten", "label": "a warden is beaten" },' }],
]
const FINISH: Call = ['finish', { notes: 'Wardens to fight.', checklist: [{ id: 'second-game', ok: true, note: 'sword.js does it' }] }]
const no = () => router.tools([], { text: 'No' })
async function core(sword: string, bot: string) {
  const g = await launched(), id = J.createJob({ gameId: g, kind: 'milestone', milestone: 'core', budget: 9_000_000 })!
  router.replies = [router.tools(work(sword, bot)), router.tools([FINISH]), no(), no(), no(), no()]
  await runJob(id)
  const all = JSON.stringify(router.chats.at(-1)!.body.messages)
  return { g, all, job: J.jobById(id)!, live: D.get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', g)!.n, feed: D.all<{ message: string }>('SELECT message FROM events WHERE game_id = ? ORDER BY id', g).map((e) => e.message).join('\n') }
}
const STRIKE = `export function sword(ctx) { if (ctx.input.pressed('attack')) ctx.moment('enemy-beaten') }`
const IN = /part is in\. Our test player has seen it work\./

test('from the prompt to a version that players get: the test player strikes, the moment is seen, and it goes out', async () => {
  const r = await core(STRIKE, `if (ctx.time.now > 3) ctx.bot.press('attack')`)
  expect(D.get('SELECT template, second FROM games WHERE id = ?', r.g)).toEqual({ template: 'runner', second: 'slasher' })
  expect(r.all).toContain('THE SWORD FILE')
  expect([r.job.error, r.job.status, r.live]).toEqual([null, 'passed', 2])
  expect(r.feed).toMatch(IN)
}, 240_000)

// tests/second.test.ts holds the other ways to claim it against the same check, without a browser.
test('only claimed: a clock rings it later in the run, also for somebody who presses nothing, and it does not go out', async () => {
  const r = await core(`let t = 0\nexport function sword(ctx) { if (ctx.time.now > 3 && !t) { t = 1; ctx.moment('enemy-beaten') } }`, '')
  expect([r.job.status, r.live]).toEqual(['failed', 1])
  expect(r.feed).not.toMatch(IN)
  expect(r.all).toContain('It must not ring for somebody who presses nothing')
}, 600_000)

test('only claimed: it rings by itself at the start of a run, and players keep what they have', async () => {
  const r = await core(`let done\nexport function sword(ctx) { if (!done) { done = true; ctx.moment('enemy-beaten') } }`, '')
  expect([r.job.status, r.live]).toEqual(['failed', 1])
  expect(r.feed).not.toMatch(IN)
  expect(r.all).toMatch(/Our test player has not seen the part out of/)
}, 400_000)
