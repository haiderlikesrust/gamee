import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { settingsSchema } from '../src/lib/types'
import { ECONOMY, FakeRouter, MAIN, sandbox } from './builder-helpers'

// Coins from before there were parts: what the AI reads, and the tools it gets, are the same letters as before, whatever the
// switch says. And coins with a parts.json: no way leads to a protected file, not in a repair either.

sandbox({ DEMO_AI_LIMIT_USD: '1000' })
const pt = vi.hoisted(() => ({ shot: Buffer.alloc(0) }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({ ...(await original<typeof import('../src/lib/server/ai/stage')>()), requirePlaytest: async () => {} }))
vi.mock('../src/lib/server/ai/playtest', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/playtest')>()),
  playtest: async (_: string, __: string, o: { quick?: boolean } = {}) => ({ screenshot: pt.shot, report: { ok: true, reasons: [], readyMs: 500, runStarted: true, runsEnded: 1, bestScore: 10, errors: [], blocked: [], blank: false, fps: { average: 60, low: 50 }, drawCalls: 50, triangles: 900, moments: [], rules: [], stands: [], waiting: [], software: false, browser: 'test', durationMs: 1, ...(!o.quick && { again: { same: true, runs: 2, other: 2 } }) } }),
}))
const D = await import('../src/lib/server/db'), L = await import('../src/lib/server/ledger'), O = await import('../src/lib/server/ai/openrouter'), V = await import('../src/lib/server/ai/versions'), J = await import('../src/lib/server/ai/jobs')
const { runJob } = await import('../src/lib/server/ai/builder'), { fixedProblem } = await import('../src/lib/server/ai/parts')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url); pt.shot = await sharp({ create: { width: 960, height: 540, channels: 3, background: '#224466' } }).jpeg().toBuffer() })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = [] })
afterEach(() => { vi.unstubAllEnvs() })

const row = (id: string) => D.get<import('../src/lib/server/db').GameRow>('SELECT * FROM games WHERE id = ?', id)!
let count = 0
async function coin(id = `coin${++count}`) {
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, settings, creator, treasury, target_usd, created_at, launched_at)
         VALUES(?,?,'live','A calm walk through a snowy valley with a grappling hook','fps','claude','Frost Line','FROST','Snow.','/uploads/logo.webp','/uploads/cover.webp',?,?,'creator','treasury',100000000,1,1)`,
    id, id, JSON.stringify(ECONOMY), JSON.stringify(settingsSchema.parse({ never: 'Clowns' })))
  expect(await V.publishTemplate(row(id))).toBe(1)
  L.post({ gameId: id, account: 'ops', kind: 'ops_fee', usd: 60_000_000, ref: `fee-${id}` })
  return id
}
type Call = [string, Record<string, unknown>]
const does = (...calls: Call[]) => router.tools(calls, { cost: 0.01 })
const NOTES = { notes: 'New things for players.', checklist: [{ id: 'never-0', ok: true, note: 'nowhere' }] }
/** Runs one job of this kind. The bug it repairs has always the same id. */
async function runs(id: string, kind: 'playable' | 'core' | 'autofix' | 'request') {
  if (kind === 'autofix') D.run(`INSERT INTO bugs(id, game_id, version_n, source, signature, message, count, status, first_seen, last_seen) VALUES(?,?,1,'auto','x','boom is not a function',3,'open',1,1)`, `bug-${id}`, id)
  const job = J.createJob({ gameId: id, budget: 3_000_000, ...(kind === 'autofix' ? { kind, instructions: JSON.stringify({ bugs: [`bug-${id}`] }) } : kind === 'request' ? { kind, instructions: 'More snow' } : { kind: 'milestone', milestone: kind }) })!
  await runJob(job)
  return D.get<{ status: string; error: string | null }>('SELECT status, error FROM jobs WHERE game_id = ? ORDER BY rowid DESC', id)!
}
const said = (i: number) => String(router.chats[i]!.body.messages.filter((m) => m.role === 'tool').at(-1)!.content)

// ---- From before ----------------------------------------------------------------------------------------

/** Of the prompt, the task and the tools of the first request, taken from commit d15c989 with these same tests. When a text for every game is changed on purpose, take the new ones. */
const LETTERS = {
  // The first version was told on purpose that people are waiting for it, see atOncePart.
  playable: 'ef44036a3e2a1da5 8e46045a07cb1805 b056d01148e167a8',
  core: 'ef44036a3e2a1da5 375255a35739411c b056d01148e167a8',
  autofix: 'ef44036a3e2a1da5 373132bfeee6349e b056d01148e167a8',
  request: 'ef44036a3e2a1da5 63b901ac170f212f b056d01148e167a8',
}
const letters = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16)

describe('a coin from before there were parts', () => {
  // The page for the job that builds a missing part is there, and no other game is told of it.
  beforeAll(() => writeFileSync('games/docs/new-part.md', '# New part: a thing no part does'))
  for (const kind of ['playable', 'core', 'autofix', 'request'] as const) test(`reads the same letters as before: ${kind}`, async () => {
    const id = await coin(`old-${kind}`)
    vi.stubEnv('PARTS', 'on')
    router.replies = [does(['finish', NOTES]), ...Array.from({ length: 4 }, () => router.tools([], { text: 'Done.', cost: 0.01 }))]
    await runs(id, kind)
    const { messages, tools } = router.chats[0]!.body, now = messages.map((m) => letters(JSON.stringify(m))).concat(letters(JSON.stringify(tools))).join(' ')
    if (process.env.SHOW_LETTERS) console.log(`LETTERS ${kind}: '${now}' ${JSON.stringify(messages[1])}`)
    expect(existsSync(path.join(V.versionDir(id, 1), 'src/parts.json'))).toBe(false)
    expect(now).toBe(LETTERS[kind])
  })
  test('has no tool for parts, and its AI cannot make a parts.json either', async () => {
    const id = await coin()
    vi.stubEnv('PARTS', 'on')
    router.replies = [does(['part', { find: '' }], ['write_file', { path: 'parts.json', content: OURS }], ['write_file', { path: 'Parts.json', content: OURS }]), does(edit('speed = 3', 'speed = 4', 'rules.js'), ['playtest', {}]), does(['finish', NOTES])]
    expect(await runs(id, 'core')).toMatchObject({ status: 'passed' })
    expect(router.chats[1]!.body.messages.filter((m) => m.role === 'tool').map((m) => String(m.content).split('\n')[0])).toEqual(['There is no tool called "part".', expect.stringContaining('keeps for itself'), expect.stringContaining('keeps for itself')])
    expect(existsSync(file(id, 2, 'parts.json'))).toBe(false)
  })
  test('that has a file of this name for something else can go on with it', async () => {
    const id = await coin()
    writeFileSync(file(id, 1, 'parts.json'), '{"wheels":4}')
    vi.stubEnv('PARTS', 'on')
    router.replies = [does(['write_file', { path: 'parts.json', content: '{"wheels":6}' }], ['playtest', {}]), does(['finish', NOTES])]
    expect(await runs(id, 'core')).toMatchObject({ status: 'passed' })
    expect(readFileSync(file(id, 2, 'parts.json'), 'utf8')).toBe('{"wheels":6}')
    // It cannot become one of ours that way.
    router.chats = []; router.replies = [does(['write_file', { path: 'parts.json', content: OURS }], ['playtest', {}]), does(['finish', NOTES])]
    expect(await runs(id, 'request')).toMatchObject({ status: 'failed' })
    expect(said(2)).toContain('Not accepted. parts.json is a name')
    expect(row(id).version_n).toBe(2)
  })
})

// ---- With a parts.json ------------------------------------------------------------------------------------

const OURS = '{"v":1,"parts":[],"fixed":["rules.js"]}', GUN = ['export const speed = 3', 'export const reload = (gun) => gun.shots + 12', 'export const recoil = (gun) => gun.kick * 1.4', 'export const damage = (gun, far) => gun.power / far', 'export const spread = (gun) => gun.angle * 0.02', ''].join('\n')
const file = (id: string, n: number, f: string) => path.join(V.versionDir(id, n), 'src', f)
const edit = (old: string, now: string, f = 'main.js'): Call => ['edit_file', { path: f, old, new: now }]
/** A coin whose rules.js is protected. */
async function guarded() {
  const id = await coin()
  writeFileSync(file(id, 1, 'rules.js'), GUN); writeFileSync(file(id, 1, 'parts.json'), OURS)
  return id
}
const FINE = edit('defineGame({ speed })', 'defineGame({ speed, title: 1 })'), later = (n = 3) => Array.from({ length: n }, () => does(['finish', { ...NOTES }]))

describe('a protected file', () => {
  for (const [kind, on] of [['core', 'on'], ['core', 'off'], ['autofix', 'on'], ['autofix', 'off'], ['request', 'on'], ['playable', 'on']] as const) test(`cannot be written or deleted: ${kind}, with the switch ${on}`, async () => {
    const id = await guarded(), fixed = kind === 'autofix' ? { ...NOTES, fixed_bugs: [`bug-${id}`] } : NOTES
    vi.stubEnv('PARTS', on)
    router.replies = [does(edit('speed = 3', 'speed = 9', 'rules.js'), ['delete_file', { path: 'rules.js' }], ['write_file', { path: 'Rules.js', content: 'x' }], ['delete_file', { path: 'parts.json' }]), does(FINE, ['playtest', {}]), does(['finish', fixed])]
    expect(await runs(id, kind)).toMatchObject({ status: 'passed' })
    const tools = router.chats[1]!.body.messages.filter((m) => m.role === 'tool').map((m) => String(m.content))
    expect(tools.map((t) => /protected file|kept by|edit_file/.test(t))).toEqual([true, true, true, true])
    expect([readFileSync(file(id, 2, 'rules.js'), 'utf8'), readFileSync(file(id, 2, 'parts.json'), 'utf8')]).toEqual([GUN, OURS])
    expect(JSON.stringify(router.chats[0]!.body.messages[1])).toContain('Protected files')
  })
  test('cannot be copied under another name, and not be left out', async () => {
    const id = await guarded(), copy = GUN.replace('speed = 3', 'speed = 9')
    router.replies = [does(['write_file', { path: 'mine.js', content: copy }], ['write_file', { path: 'main.js', content: `${MAIN.replace('speed }', 'speed as old }')}import { speed } from './mine.js'\n` }], ['playtest', {}]), does(['finish', NOTES]),
      does(['delete_file', { path: 'mine.js' }], ['write_file', { path: 'main.js', content: MAIN.replace("import { speed } from './rules.js'", 'const speed = 9') }], ['playtest', {}]), ...later()]
    expect(await runs(id, 'core')).toMatchObject({ status: 'failed' })
    expect(said(1)).toContain('mine.js is a copy of rules.js')
    expect(said(2)).toContain('Not accepted. mine.js is a copy')
    expect(said(3)).toContain('main.js does not use it any more')
    expect(row(id).version_n).toBe(1)
  })
  test('counts as left out when its line is only a comment, and lines that stood in two files before are no copy', async () => {
    const id = await guarded(), from = path.join(V.versionDir(id, 1), 'src'), now = path.join(V.jobDir(id, 'x'))
    cpSync(from, now, { recursive: true })
    const main = readFileSync(path.join(now, 'main.js'), 'utf8')
    writeFileSync(path.join(now, 'main.js'), `${main.replace("import { speed } from './rules.js'", "// import { speed } from './rules.js'\nconst speed = 9")}\n`)
    expect(fixedProblem(from, now)).toContain('main.js does not use it any more')
    writeFileSync(path.join(now, 'main.js'), main.replace('import { speed }', 'import {\n  speed,\n}'))
    expect(fixedProblem(from, now)).toBeNull()
    writeFileSync(path.join(from, 'twin.js'), GUN); writeFileSync(path.join(now, 'twin.js'), `${GUN}export const more = 1\n`)
    expect(fixedProblem(from, now)).toBeNull()
  })
  test('that was changed in some other way is found before anybody gets it, in a repair as well', async () => {
    for (const kind of ['core', 'autofix'] as const) {
      const id = await guarded(), fixed = { ...NOTES, fixed_bugs: [`bug-${id}`] }, change = () => {
        const at = D.get<{ id: string }>(`SELECT id FROM jobs WHERE game_id = ? AND status = 'running'`, id)!.id
        writeFileSync(path.join(V.jobDir(id, at), 'rules.js'), GUN.replace('speed = 3', 'speed = 9'))
      }
      router.chats = []
      router.replies = [does(FINE, ['playtest', {}]), () => { change(); return does(['finish', fixed]) }, ...later()]
      expect(await runs(id, kind)).toMatchObject({ status: 'failed' })
      expect(said(2)).toContain('Not accepted. rules.js is a protected file')
      expect(row(id).version_n).toBe(1)
    }
  })
})

test('a new coin gets its parts.json only with the switch on, and then the tool', async () => {
  const dir = path.join(process.cwd(), 'games/parts/rules')
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, 'part.json'), JSON.stringify({ id: 'rules', v: 1, name: 'The rules', what: 'How fast everything is in this game.', from: 'fps', files: ['rules.js'], how: 'set', look: ['soft'], tried: ['fps'], cost: 1, matches: true, touch: true }))
  const off = await coin()
  expect(existsSync(file(off, 1, 'parts.json'))).toBe(false)
  vi.stubEnv('PARTS', 'on')
  const on = await coin()
  expect(JSON.parse(readFileSync(file(on, 1, 'parts.json'), 'utf8'))).toEqual({ v: 1, parts: [{ id: 'rules', v: 1, files: ['rules.js'] }], fixed: [] })
  for (const id of [off, on]) { router.replies = [does(['finish', NOTES]), ...later()]; await runs(id, 'core') }
  const names = router.chats.filter((c) => c.body.messages.length === 2).map((c) => (c.body.tools as { function: { name: string } }[]).some((t) => t.function.name === 'part'))
  expect(names).toEqual([false, true])
})
