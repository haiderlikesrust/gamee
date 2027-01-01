import { cpSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import type { Brief } from '../src/lib/brief'
import type { Build } from '../src/lib/director'
import { ECONOMY, FakeRouter, PRICE, sandbox, type Seen } from './builder-helpers'

// What a job can afford at list prices, with the real engine reference, the real template and the real
// request bodies. The provider is scripted: it remembers what it was sent and prices each request the way
// a prompt cache does. Prints the numbers with COST_REPORT=1.

const project = process.cwd()
const root = sandbox({ DEMO_AI_LIMIT_USD: '1000' })
for (const p of ['games/ENGINE.md', 'games/docs', 'games/templates/fps', 'games/templates/racer']) cpSync(path.join(project, p), path.join(root, p), { recursive: true })
// Nothing is played here, so an empty engine for its look is enough.
for (const d of ['public/engine/v1', 'engine-test/v1']) { mkdirSync(path.join(root, d), { recursive: true }); writeFileSync(path.join(root, d, 'engine-real.js'), '') }
/** busy: the next test finds a problem. A first version would be live with the first one it passes, and here it shall use up its money. */
const pt = vi.hoisted(() => ({ shot: Buffer.alloc(0), busy: false }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async () => ({
    screenshot: pt.shot,
    report: { ok: !pt.busy || (pt.busy = false), reasons: [], readyMs: 900, runStarted: true, runsEnded: 1, bestScore: 900, errors: [], blocked: [], blank: false, fps: { average: 50, low: 40 }, drawCalls: 120, triangles: 90_000, stands: [], moments: [], rules: [], waiting: [], browser: 'test', durationMs: 1, again: { same: true, runs: 1, other: 0 } },
  }),
}))
const { env } = await import('../src/lib/server/env')
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const V = await import('../src/lib/server/ai/versions')
const B = await import('../src/lib/server/brief')
const J = await import('../src/lib/server/ai/jobs')
const S = await import('../src/lib/server/ai/scheduler')
const { orderCover } = await import('../src/lib/server/ai/cover-orders')
const { runJob } = await import('../src/lib/server/ai/builder')

const OPUS = { prompt: '0.000004', completion: '0.00002', input_cache_write: '0.000005', input_cache_read: '0.0000002' }
const router = new FakeRouter()
beforeAll(async () => {
  router.prices = {
    'anthropic/claude-opus-5.6': OPUS,
    'openai/gpt-6.2-sol': { ...PRICE, overrides: [{ min_prompt_tokens: LONG, prompt: '0.000004', completion: '0.000015', input_cache_write: '0.000005', input_cache_read: '0.0000002' }] },
  }
  await router.start()
  O.useFakeOpenRouter(router.url)
  pt.shot = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#224466' } }).jpeg().toBuffer()
})
afterAll(() => router.stop())

/** Bytes of code and prose per token. Lower is the careful assumption. One test below uses what a real build showed. */
const USUAL = Number(process.env.COST_BYTES ?? 3), MEASURED = 2.15
let perToken = USUAL
const LONG = 272_000 // OpenAI doubles the price of a prompt this long
const PICTURE = 442 // 768 x 432 divided by 750
const pictures = (v: unknown) => JSON.stringify(v).split('data:image/jpeg').length - 1
const textOf = (v: unknown) => JSON.stringify(v, (key, value: unknown) => (key === 'url' ? '' : value))
const tokensOf = (v: unknown) => Math.ceil(Buffer.byteLength(textOf(v)) / perToken) + pictures(v) * PICTURE

/** What the owner's own sentence becomes after the questions, with two lines more. */
const BRIEF: Brief = {
  game: 'A first-person shooter. The last one standing wins.', never: ['Blood.', 'Clowns.'], coins: ['The best one of every day'],
  must: ([['The player is up against fighters run by the computer.', 'core'], ['The weapons are real kinds of guns, with recoil and reloading.', 'core'], ['It takes place in an abandoned city.', 'world'], ['It looks and feels dark and tense.', 'playable'], ['A helicopter circles over the last fight.', 'depth']] as const).map(([text, step], i) => ({ id: `m${i + 1}`, text, step })),
  not: [{ wish: 'multiplayer', id: 'together' }, { wish: 'wins fee pot', id: 'pot' }, { wish: 'cod', id: 'brands' }],
}

/** A plan as long as one can be, so that no real one costs more to write or to read. */
const long = (n: number) => 'A bathroom as large as a valley with taps and tiles and foam. '.repeat(5).slice(0, n - 1).trim()
const PLAN = {
  title: 'Tile Rush', world: long(180), picture: long(220), hands: long(200), choice: long(220), move: { name: 'Tap swing', what: long(280), when: 'somebody swings around a tap', taught: long(180), miss: long(180) },
  camera: long(120), handling: long(120), goal: long(180), end: long(140), art: long(180), screen: long(140), sound: long(140), parts: Array.from({ length: 8 }, (_, i) => ({ name: `Part number ${i}`, is: 'change', note: long(120) })),
}
const EYES = { world: 0, things: 0, art: 0, screen: 0, same: [long(130), long(130), long(130)], order: long(350) }
/** Tokens a small model thinks before it answers, with effort low. */
const THOUGHT = 600

interface Work { bytes: number; reasoning: number }
interface Result { status: string; usd: number; turns: number; written: number; firstUsd: number; prompt: number; trims: number; /** What the plan and the comparison cost, in dollars, and the tokens that went in and came out. */ extra: number; asked: string[] }

/** Works until the builder stops it: one new file per turn, a file read back on every second, a playtest on every third. */
async function simulate(o: { builder: string; milestone: 'playable' | 'core'; /** starter: what a launch leaves for the first build, worked out by the site itself. */ budget: number | 'starter'; /** The budget of the whole build in dollars. */ target?: number; /** Creator fees that are there already, in dollars. */ earned?: number; work: Work; brief?: Brief; build?: Build; /** The second game of a mix. All of it that may be read is read. */ second?: string; /** With a plan before the build and the comparison after it. The builder says it is done after so many turns. */ plan?: number }): Promise<Result> {
  const id = `cost-${o.builder}-${o.budget}${o.brief ? '-brief' : ''}${o.target ? `-${o.target}-${o.earned ?? 0}` : ''}${o.build ? '-orders' : ''}${o.second ? '-mix' : ''}${o.plan ? `-plan${o.plan}` : ''}-${perToken}`.replace('.', '-')
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live',?,'fps',?,'Frost Line','FROST','Hold the line in the snow.','/x.webp',NULL,?,?,'t',?,1,1)`,
    // A creator of its own, because a wallet gets the starter money at once for two coins a day only.
    id, id, 'A wave shooter in a frozen harbour. '.repeat(20), o.builder, JSON.stringify(ECONOMY), `creator ${id}`, (o.target ?? env().TARGET_BUDGET_USD) * 1e6)
  await V.publishTemplate(D.get('SELECT * FROM games WHERE id = ?', id)!)
  if (o.budget === 'starter') { L.creditStarter(id); orderCover(id); if (o.earned) L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: o.earned * 1e6, ref: id }) }
  else L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: id })
  if (o.brief) B.saveBrief(id, o.brief)
  if (o.build) D.run('UPDATE games SET settings = ? WHERE id = ?', JSON.stringify({ build: o.build }), id)
  if (o.second) D.run('UPDATE games SET second = ? WHERE id = ?', o.second, id)
  router.chats = []
  let sent: string[] = []
  const r: Result = { status: '', usd: 0, turns: 0, written: 0, firstUsd: 0, prompt: 0, trims: 0, extra: 0, asked: [] }
  const answer = (seen: Seen) => {
    const price = router.prices[seen.body.model] ?? PRICE
    if (!seen.body.tools) {
      const plan = textOf(seen.body.messages[0]).includes('You plan a small'), tokens = tokensOf(seen.body.messages) + tokensOf((seen.body as { response_format?: unknown }).response_format), said = JSON.stringify(plan ? PLAN : EYES), out = Math.min(tokensOf(said) + THOUGHT, seen.body.max_tokens)
      const usd = tokens * Number(price.prompt) + out * Number(price.completion)
      r.extra += usd; r.asked.push(`${plan ? 'plan' : 'comparison'} ${tokens} in, ${out} out, $${usd.toFixed(4)}`)
      return router.tools([], { text: said, cost: usd, tokens: [tokens, out] })
    }
    const all: unknown[] = [seen.body.tools, ...seen.body.messages]
    const now = all.map(textOf)
    let same = 0
    while (same < sent.length && sent[same] === now[same]) same++
    if (same < sent.length) r.trims++
    const cached = all.slice(0, same).reduce<number>((s, m) => s + tokensOf(m), 0)
    r.prompt = all.reduce<number>((s, m) => s + tokensOf(m), 0)
    sent = now
    const turn = router.chats.length
    // A game may have 40 files, so later turns go over earlier ones again.
    const file = `part${turn % 24}.js`
    const content = `export const part = '${`${turn} `.padEnd(o.work.bytes, 'x')}'\n`
    const calls: [string, Record<string, unknown>][] = [['write_file', { path: o.milestone === 'playable' ? `new${turn}.js` : file, content }]]
    // A first version that changes nothing for players is not taken.
    if (o.milestone === 'playable' && turn - r.asked.length === 1) calls.push(['edit_file', { path: 'main.js', old: 'Building the town', new: 'Building the harbour' }])
    if (turn % 2 === 0) calls.push(['read_file', { path: turn % 4 ? 'enemies.js' : 'main.js' }])
    if (turn % 3 === 0) { calls.push(['playtest', {}]); pt.busy = o.milestone === 'playable' && !o.plan }
    if (o.plan && turn - r.asked.length >= o.plan) calls.push(['finish', { notes: 'New things for players.', checklist: [...BRIEF.must.map((m) => ({ id: m.id, ok: true, note: 'new2.js does it' })), ...BRIEF.never.map((_, i) => ({ id: `never-${i + 1}`, ok: true, note: 'nowhere' }))] }])
    if (o.second && turn < 8) calls.push(['read_second', { file: ['TEMPLATE.md', 'kart.js', 'racers.js', 'track.js', 'rivals.js', 'main.js', 'gadgets.js'][turn - 1]! }])
    const out = Math.min(tokensOf(calls) + o.work.reasoning, seen.body.max_tokens)
    r.written += content.length
    const long = seen.body.model.startsWith('openai/') && r.prompt >= LONG
    const usd = (cached * Number(price.input_cache_read) + (r.prompt - cached) * Number(price.input_cache_write)) * (long ? 2 : 1) + out * Number(price.completion) * (long ? 1.5 : 1)
    r.firstUsd ||= usd
    return router.tools(calls, { cost: usd, tokens: [r.prompt, out] })
  }
  router.replies = Array.from({ length: 80 }, () => answer)
  if (o.budget === 'starter') S.scheduleBuilds()
  else J.createJob({ gameId: id, kind: 'milestone', milestone: o.milestone, budget: o.budget })
  const job = D.get<{ id: string }>('SELECT id FROM jobs WHERE game_id = ? AND milestone = ?', id, o.milestone)!.id
  await runJob(job)
  const done = J.jobById(job)!
  // The cover is paid from the same dollar, and it is ordered first.
  if (o.budget === 'starter') expect(done.budget_usd).toBe(o.earned ? 1_000_000 : 920_000)
  return { ...r, status: done.status, usd: done.spent_usd / 1e6, turns: router.chats.length }
}

const report = (name: string, r: Result) => {
  if (process.env.COST_REPORT) console.log(`COST ${name}: ${r.status}, ${r.turns} turns, $${r.usd.toFixed(3)} spent, first request $${r.firstUsd.toFixed(3)}, last prompt ${r.prompt} tokens, ${Math.round(r.written / 1024)} KB of code written, ${r.trims} trims`)
}

test('the starter credit pays for a real first build', async () => {
  const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 } })
  report('starter, $0.92 of $1.00, Opus', r)
  expect(r.status).toBe('passed')
  expect(r.usd).toBeLessThanOrEqual(0.92)
  expect(r.turns).toBeGreaterThanOrEqual(9)
})

// The site runs with $30 since the change to pump.fun. One percent of that was 30 cents, and the first real build ended there without a line of code.
test.each([0, 5])('and it does with the 30 dollars the site really has, when the coin has earned %i more', async (earned) => {
  const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', target: 30, earned, work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF })
  report(`starter of a $30 build, ${earned} earned`, r)
  expect(r.status).toBe('passed')
  expect(r.turns).toBeGreaterThanOrEqual(9)
})

test('and it does with a brief, which stands in every request', async () => {
  const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF })
  report('starter with a brief, $0.92 of $1.00, Opus', r)
  expect(r.status).toBe('passed')
  expect(r.usd).toBeLessThanOrEqual(0.92)
  expect(r.turns).toBeGreaterThanOrEqual(8)
})

// The prices of the small model: what it costs today, and what it would cost when somebody sets it to the model of a first build.
test.each([['the small model', { prompt: '0.0000001', completion: '0.0000005', input_cache_write: '0.000000125', input_cache_read: '0.00000001' }, 4], ['a model as dear as the builder', PRICE, 3]])('the plan and the comparison together stay under five cents, with %s', async (name, price, turns) => {
  perToken = MEASURED
  env().DESIGN_FIRST = 'on'
  router.prices['anthropic/claude-haiku-5.5'] = price
  const forget = () => { D.run(`DELETE FROM kv WHERE key = 'openrouter.models'`); O.useFakeOpenRouter(router.url) }
  forget()
  try {
    const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF, plan: turns })
    report(`a plan and a comparison with ${name}: $${r.extra.toFixed(4)} for ${r.asked.join('; ')}`, r)
    expect(r.status).toBe('passed')
    expect(r.asked[0]).toMatch(/^plan/)
    expect(r.asked.length).toBeLessThanOrEqual(2)
    expect(r.extra).toBeLessThan(0.05)
    expect(r.usd).toBeLessThanOrEqual(0.92)
  } finally { perToken = USUAL; env().DESIGN_FIRST = 'off'; delete router.prices['anthropic/claude-haiku-5.5']; forget() }
})

test('and it does with as many tokens as a real build had', async () => {
  // Opus 5.6 costs twice as much a token. Sonnet 5.6, 24 December 2026: 54,800 tokens in the first request, $0.137 for them, and done after four requests and $0.31.
  // That was before a small job got only the pages and files it needs.
  perToken = MEASURED
  try {
    const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF })
    report('starter with a brief and the tokens of a real build', r)
    expect(r.status).toBe('passed')
    expect(r.usd).toBeLessThanOrEqual(0.92)
    expect(r.firstUsd).toBeLessThan(0.254)
    expect(r.turns).toBeGreaterThanOrEqual(6)
  } finally { perToken = USUAL }
})

test('a mix of two games is built for the same money, with all of the second game read that may be', async () => {
  perToken = MEASURED
  try {
    const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF, second: 'racer' })
    report('starter for a mix, with a brief and the tokens of a real build', r)
    expect(r.status).toBe('passed')
    expect(r.usd).toBeLessThanOrEqual(0.92)
    expect(r.turns).toBeGreaterThanOrEqual(5)
    // The second half of it is one step of nine dollars, and stays inside of it as well.
    const core = await simulate({ builder: 'claude', milestone: 'core', budget: 9_000_000, work: { bytes: 4_000, reasoning: 900 }, brief: BRIEF, second: 'racer' })
    report('core for a mix, $9.00, Opus', core)
    expect(core.usd).toBeLessThanOrEqual(9)
    expect(core.turns).toBeGreaterThanOrEqual(25)
  } finally { perToken = USUAL }
}, 120_000)

/** As many locks and tests as a creator can have, all of them as long as they can be. */
const ORDERS: Build = {
  locks: [{ on: 'colours' }, { on: 'controls' }, { on: 'name' }, { on: 'points' }, ...Array.from({ length: 16 }, (_, i) => ({ on: 'words' as const, key: `${i} `.padEnd(120, 'the way it is ') .trim() }))],
  checks: Array.from({ length: 12 }, (_, i) => ({ id: `t-order${i}`, text: `${i} `.padEnd(180, 'it must always be so ').trim() })),
}
test('and it does with every lock and every test a creator can write down', async () => {
  const r = await simulate({ builder: 'claude', milestone: 'playable', budget: 'starter', work: { bytes: 2_400, reasoning: 400 }, brief: BRIEF, build: ORDERS })
  report('starter with a brief, 20 locks and 12 tests', r)
  expect(r.status).toBe('passed')
  expect(r.usd).toBeLessThanOrEqual(0.92)
  expect(r.turns).toBeGreaterThanOrEqual(8)
})

test.each([['quick', 1_000_000, 6], ['normal', 1_500_000, 10], ['careful', 4_000_000, 20]] as const)('what "%s" pays for, with all of these orders', async (care, budget, turns) => {
  perToken = MEASURED
  try {
    const r = await simulate({ builder: 'claude', milestone: 'core', budget, work: { bytes: 4_000, reasoning: 900 }, brief: BRIEF, build: { ...ORDERS, care } })
    report(`${care}, $${(budget / 1e6).toFixed(2)}`, r)
    expect(r.usd).toBeLessThanOrEqual(budget / 1e6)
    expect(r.turns).toBeGreaterThanOrEqual(turns)
  } finally { perToken = USUAL }
}, 120_000)

test('the smallest job can still change something', async () => {
  const r = await simulate({ builder: 'claude', milestone: 'playable', budget: J.MIN_JOB_USD, work: { bytes: 1_200, reasoning: 300 } })
  report('smallest', r)
  expect(r.status).toBe('passed')
  expect(r.turns).toBeGreaterThanOrEqual(4)
})

test.each([['claude', 'Opus'], ['chatgpt', 'GPT']])('the core milestone has room for a whole game: %s', async (builder, name) => {
  const r = await simulate({ builder, milestone: 'core', budget: 9_000_000, work: { bytes: 9_000, reasoning: 1_500 } })
  report(`core, $9.00, ${name}`, r)
  expect(r.status).toBe('passed')
  expect(r.usd).toBeLessThanOrEqual(9)
  expect(r.turns).toBeGreaterThanOrEqual(40)
}, 120_000)
