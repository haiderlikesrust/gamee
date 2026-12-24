import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { FakeRouter, MAIN, MANIFEST, sandbox } from './builder-helpers'
import { wallet } from './kit'

// The first version of a game is built before anybody signs, a finished game that does not run starts no coin, and a
// model that read the text or is down changes nothing about who may launch. Folders of its own, no browser, no network.

const played = vi.hoisted(() => ({ next: [] as (() => unknown)[], dirs: [] as string[] }))
vi.mock('../src/lib/server/ai/playtest', async (real) => ({
  ...await real<object>(),
  playtest: async (_id: string, dir: string) => { played.dirs.push(dir); const f = played.next.shift(); if (!f) throw new Error('nobody plays here'); return f() },
}))

const root = sandbox({ SITE_URL: 'http://localhost:3101' })
const folder = (id: string) => path.join(root, 'games/templates', id)
const put = (id: string, main = 'import { defineGame } from "@ploot/engine"\nexport default defineGame({})\n') => {
  mkdirSync(folder(id), { recursive: true })
  writeFileSync(path.join(folder(id), 'main.js'), main)
  writeFileSync(path.join(folder(id), 'TEMPLATE.md'), '# Guide')
  writeFileSync(path.join(folder(id), 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id }))
}
put('racer')
put('runner')

const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const launch = await import('../src/lib/server/launch')
const games = await import('../src/lib/server/games')
const B = await import('../src/lib/server/brief')
const { checkBases } = await import('../src/lib/server/ai/health')
const { baseHash, baseState, doubtBase } = await import('../src/lib/server/ai/base-state')
const { PlaytestUnavailable, TooSlowHere } = await import('../src/lib/server/ai/stage')
const { templatesOnDisk, templateProblem } = await import('../src/lib/server/ai/templates')
const { askWithLocks } = await import('../src/lib/server/ai/lock')
const { missingKind } = await import('../src/lib/server/ai/ask/kinds')
const { wishesIn } = await import('../src/lib/server/ai/ask/wishes')
const { chain } = await import('../src/lib/server/chain')
const { basesView, baseAlerts } = await import('../src/app/admin/bases-server')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

const router = new FakeRouter()
let logo = ''
beforeAll(async () => {
  await router.start()
  O.useFakeOpenRouter(router.url)
  logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 })
})
afterAll(() => { router.stop(); D.db().close(); process.chdir(path.parse(root).root); try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows lets go of a folder a little later. */ } })
beforeEach(() => { router.chats = []; router.replies = []; played.next = []; played.dirs = []; for (const t of ['asks', 'rate_limits', 'plans', 'kv']) D.run(`DELETE FROM ${t}`) })

const PROMPT = 'A neon arena shooter with waves of robots in an old mall'
const draft = (more: Partial<Draft> = {}): Draft => ({ name: 'Mall Watch', symbol: 'MALL', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt: PROMPT, economy: blankEconomy(), settings: { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }, ...more })
const why = (p: Promise<unknown>) => p.then(() => null, (e: { status: number; code: string; message: string }) => e)
const rows = () => ['games', 'versions', 'events', 'briefs', 'intents'].map((t) => D.get<{ n: number }>(`SELECT COUNT(*) n FROM ${t}`)!.n)
const folders = () => { const at = path.join(root, 'data/games'); return existsSync(at) ? readdirSync(at) : [] }
const say = (x: object) => router.tools([], { text: JSON.stringify(x), cost: 0.004 })
const answerTo = (prompt: string, as: (w: string) => { as: string; id?: string }) => ({
  understood: 'A shooter in an old mall with waves of robots.', game: 'A first-person shooter in an old mall. Waves of robots come at the player.',
  wishes: wishesIn(prompt).map((w, i) => ({ n: i + 1, id: '', line: '', ...as(w) })), questions: [],
})
const silent = () => vi.spyOn(console, 'error').mockImplementation(() => {})

describe('built before anybody signs', () => {
  test('the first version is there when the wallet opens, and going live builds nothing more', async () => {
    const who = wallet()
    const p = await launch.prepareLaunch(draft(), who, 0n)
    expect(games.gameById(p.gameId)).toMatchObject({ status: 'launching', version_n: 1 })
    expect(existsSync(path.join(root, 'data/games', p.gameId, 'v1/main.js'))).toBe(true)
    // Even when the finished game breaks in between.
    writeFileSync(path.join(folder('fps'), 'main.js'), 'export default {')
    try { await launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who) } finally { writeFileSync(path.join(folder('fps'), 'main.js'), MAIN) }
    expect(games.gameById(p.gameId)).toMatchObject({ status: 'live', version_n: 1 })
    expect(D.all(`SELECT 1 FROM events WHERE game_id = ? AND type = 'published'`, p.gameId)).toHaveLength(1)
  })
  test('one that does not build is refused before the chain hears of it, and leaves nothing behind', async () => {
    const [before, dirs, quiet, asked] = [rows(), folders(), silent(), vi.spyOn(chain(), 'prepareLaunch')]
    writeFileSync(path.join(folder('fps'), 'main.js'), 'export default {')
    try {
      const e = await why(launch.prepareLaunch(draft(), wallet(), 0n))
      expect(e).toMatchObject({ status: 503, code: 'not_built', message: expect.stringContaining('nothing was charged') })
      expect(asked).not.toHaveBeenCalled()
    } finally { writeFileSync(path.join(folder('fps'), 'main.js'), MAIN); quiet.mockRestore(); asked.mockRestore() }
    expect([rows(), folders()]).toEqual([before, dirs])
  })
  test('a launch nobody signed takes its files with it', async () => {
    const dirs = folders()
    const p = await launch.prepareLaunch(draft(), wallet(), 0n)
    expect(folders()).toContain(p.gameId)
    D.run('UPDATE games SET created_at = created_at - 7200000 WHERE id = ?', p.gameId)
    await launch.sweepLaunches()
    expect(folders()).toEqual(dirs)
    for (const t of ['versions', 'events', 'briefs']) expect(D.all(`SELECT 1 FROM ${t} WHERE game_id = ?`, p.gameId)).toEqual([])
    expect(games.gameById(p.gameId)).toBeUndefined()
  })
})

describe('a finished game is tried before many coins start from it', () => {
  const report = (reasons: string[]) => () => ({ report: { ok: !reasons.length, reasons }, screenshot: null })
  const good = report([]), bad = report(['The screen is blank or one flat colour.'])
  const state = (id: string) => baseState(id)?.state

  test('each once per version of its files, one at a time', async () => {
    played.next = [good, good, good]
    expect(await checkBases()).toMatch(/^fps was built and opened/)
    expect([state('fps'), state('racer')]).toEqual(['opened', undefined])
    await checkBases()
    await checkBases()
    expect(await checkBases()).toBeNull()
    expect(played.dirs).toHaveLength(3)
    // Nothing of the test stays on the disk.
    expect(readdirSync(path.join(root, 'data/bases'))).toEqual([])
    // Changed files are a new version.
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 4\n')
    played.next = [good]
    expect(await checkBases()).toMatch(/^fps/)
    expect(basesView().map((b) => [b.id, b.state])).toEqual([['fps', 'opened'], ['racer', 'opened'], ['runner', 'opened']])
    expect(baseAlerts(basesView())).toEqual([])
  })
  test('one that does not run is not offered and starts no coin, until its files change', async () => {
    // A machine that was busy for a moment is no reason.
    played.next = [bad, good, good, good]
    await checkBases()
    expect(state('fps')).toBe('opened')
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 5\n')
    played.next = [bad, bad]
    expect(await checkBases()).toMatch(/^fps does not run and is not offered/)
    expect(templatesOnDisk()).toEqual(['racer', 'runner'])
    expect(templateProblem('fps')).toBe('The screen is blank or one flat colour.')
    expect(baseAlerts(basesView())[0]).toMatchObject({ bad: true, title: 'One starting game does not run', text: expect.stringContaining('The screen is blank') })
    // The kind is not possible right now, and says so. Choosing it does not help.
    expect(await missingKind(PROMPT)).toMatchObject({ why: 'kind', wish: 'A first-person shooter', says: 'A first-person shooter is not possible right now, because our starting game for it does not run.', close: ['racer', 'runner'] })
    expect(await why(launch.prepareLaunch(draft(), wallet(), 0n))).toMatchObject({ status: 409, code: 'open_kind' })
    expect(await why(launch.prepareLaunch(draft({ start: 'fps' }), wallet(), 0n))).toMatchObject({ status: 409, code: 'no_start' })
    // Not again at once, but after an hour, and at once when somebody repairs it.
    played.next = [good, good]
    await checkBases(); await checkBases()
    played.next = []
    expect(await checkBases()).toBeNull()
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 6\n')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 })
    try { expect(templatesOnDisk()).toEqual(['fps', 'racer', 'runner']) } finally { vi.useRealTimers() }
    expect(await missingKind(PROMPT)).toBeNull()
  })
  test('one that does not build fails without a browser', async () => {
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = ')
    try {
      await checkBases()
      expect(baseState('fps')).toMatchObject({ state: 'failed', why: expect.stringMatching(/^It does not build\./) })
      expect(played.dirs).toEqual([])
    } finally { writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 3\n') }
  })
  test('without a browser a clean build is enough, and the admin page says that nobody has opened it', async () => {
    const none = () => { throw new PlaytestUnavailable('No browser could be started for playtests.') }
    played.next = [none, none, none]
    await checkBases(); await checkBases(); await checkBases()
    expect(basesView().map((b) => b.state)).toEqual(['built', 'built', 'built'])
    expect(baseAlerts(basesView())).toEqual([{ bad: false, title: 'Nobody has opened 3 starting games', text: expect.stringContaining('No browser could be started') }])
    router.replies = [say(answerTo(PROMPT, () => ({ as: 'game' })))]
    expect(games.gameById((await launch.prepareLaunch(draft(), wallet(), 0n)).gameId)).toMatchObject({ version_n: 1 })
  })
  test('a machine that is too slow to tell takes no game off the list, and forgets no fault either', async () => {
    const slow = () => { throw new TooSlowHere('This machine was too slow to finish a playtest in 8 minutes.') }
    played.next = [slow, slow, slow]
    await checkBases(); await checkBases(); await checkBases()
    expect(basesView().map((b) => b.state)).toEqual(['built', 'built', 'built'])
    expect(templatesOnDisk()).toEqual(['fps', 'racer', 'runner'])
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 7\n')
    played.next = [bad, bad]
    await checkBases()
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61 * 60_000 })
    try {
      played.next = [slow]
      await checkBases()
      expect(baseState('fps')).toMatchObject({ state: 'failed', why: 'The screen is blank or one flat colour.' })
    } finally { vi.useRealTimers() }
  })
  test('a game that was played before the release is not played again, whatever this machine said about it', async () => {
    played.next = [bad, bad]
    await checkBases()
    expect(templateProblem('fps')).toBe('The screen is blank or one flat colour.')
    const hash = (id: 'fps' | 'racer') => baseHash(folder(id), 'soft', true)
    writeFileSync(path.join(root, 'games/proven.json'), JSON.stringify({ fps: hash('fps'), racer: hash('racer'), runner: 'an older one' }))
    try {
      expect(templateProblem('fps')).toBeNull()
      const before = played.dirs.length
      expect(await checkBases()).toBe('fps, racer: played before this release, so not again here')
      expect([state('fps'), state('racer'), state('runner'), played.dirs.length - before]).toEqual(['opened', 'opened', undefined, 0])
      // The list is about these files only.
      played.next = [good]
      expect(await checkBases()).toMatch(/^runner was built and opened/)
      writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 8\n')
      played.next = [good]
      expect(await checkBases()).toMatch(/^fps was built and opened/)
    } finally { rmSync(path.join(root, 'games/proven.json')) }
  })
  test('one from the list that this machine cannot build is not offered all the same', async () => {
    const quiet = silent()
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = ')
    writeFileSync(path.join(root, 'games/proven.json'), JSON.stringify({ fps: baseHash(folder('fps'), 'soft', true), racer: baseHash(folder('racer'), 'soft', true) }))
    try {
      expect(await checkBases()).toMatch(/^fps does not run and is not offered\. It does not build/)
      expect(templatesOnDisk()).toEqual(['racer', 'runner'])
      expect(await why(launch.prepareLaunch(draft(), wallet(), 0n))).toMatchObject({ status: 409, code: 'open_kind' })
      // The others go on, and nobody opened a browser for any of that.
      expect(await checkBases()).toBe('racer: played before this release, so not again here')
      expect(played.dirs).toEqual([])
      expect(state('fps')).toBe('failed')
    } finally { rmSync(path.join(root, 'games/proven.json')); writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 9\n'); quiet.mockRestore() }
  })
  test('a broken game on the list is found by the check of a coin that started from it, and then it is off the list', async () => {
    const list = () => writeFileSync(path.join(root, 'games/proven.json'), JSON.stringify({ fps: baseHash(folder('fps'), 'soft', true) }))
    const doubt = () => doubtBase('fps', folder('fps'), 'soft', 'The screen is blank or one flat colour.')
    list()
    try {
      await checkBases()
      expect([state('fps'), played.dirs.length]).toEqual(['opened', 0])
      // It stays on offer until the worker has looked, which is at once.
      doubt()
      expect(templatesOnDisk()).toContain('fps')
      played.next = [bad, bad]
      expect(await checkBases()).toMatch(/^fps does not run and is not offered/)
      expect(templatesOnDisk()).not.toContain('fps')
      played.next = [good, good]
      await checkBases(); await checkBases()
      expect([await checkBases(), state('fps')]).toEqual([null, 'failed'])
      // The coin was broken for a reason of its own. The base is played once for that and not every hour.
      writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 10\n')
      list(); doubt()
      played.next = [good]
      expect(await checkBases()).toMatch(/^fps was built and opened/)
      doubt()
      expect([await checkBases(), state('fps'), played.next.length]).toEqual([null, 'opened', 0])
      // Too slow to tell: the list is right then.
      writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 11\n')
      list(); doubt()
      played.next = [() => { throw new TooSlowHere('This machine was too slow to finish a playtest in 8 minutes.') }]
      await checkBases()
      expect([await checkBases(), state('fps')]).toEqual([null, 'opened'])
    } finally { rmSync(path.join(root, 'games/proven.json')) }
  })
  test('nobody launches with a game that the worker is about to try, and a slow worker keeps nobody waiting for long', async () => {
    const lease = (ms: number) => D.kvSet('worker.lease', { id: 'w', until: Date.now() + ms, startedAt: Date.now() })
    const before = rows()
    router.replies = Array.from({ length: 3 }, () => say(answerTo(PROMPT, () => ({ as: 'game' }))))
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 12\n')
    // The worker looks at it first, although others are due as well.
    writeFileSync(path.join(folder('racer'), 'more.js'), 'export {}\n')
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31_000 })
    try {
      lease(60_000)
      expect(await why(launch.prepareLaunch(draft({ start: 'racer' }), wallet(), 0n))).toMatchObject({ status: 503, code: 'not_tried', message: expect.stringContaining('nothing was charged') })
      expect(rows()).toEqual(before)
      played.next = [good]
      expect(await checkBases()).toMatch(/^racer was built and opened/)
      expect(games.gameById((await launch.prepareLaunch(draft({ start: 'racer' }), wallet(), 0n)).gameId)).toMatchObject({ template: 'racer', version_n: 1 })
      // Nobody gets to the other one in time. After ten minutes a clean build has to do.
      expect(await why(launch.prepareLaunch(draft(), wallet(), 0n))).toMatchObject({ code: 'not_tried' })
      vi.setSystemTime(Date.now() + 10 * 60_000 + 1000)
      lease(60_000)
      expect(games.gameById((await launch.prepareLaunch(draft(), wallet(), 0n)).gameId)).toMatchObject({ template: 'fps', version_n: 1 })
    } finally { vi.useRealTimers() }
  })
  test('without a worker nobody waits for one', async () => {
    writeFileSync(path.join(folder('fps'), 'rules.js'), 'export const speed = 13\n')
    router.replies = [say(answerTo(PROMPT, () => ({ as: 'game' })))]
    D.kvSet('worker.lease', { id: 'w', until: Date.now() - 1000, startedAt: 0 })
    expect(games.gameById((await launch.prepareLaunch(draft(), wallet(), 0n)).gameId)).toMatchObject({ version_n: 1 })
  })
  test('slow is not broken', async () => {
    const slow = report(['The game runs at 3.1 frames per second. It needs at least 5 even without a graphics card.'])
    played.next = [slow, slow]
    await checkBases()
    expect(baseState('fps')).toMatchObject({ state: 'opened', why: expect.stringContaining('frames per second') })
  })
  test('a machine that is too slow for it says nothing about the game: it stays on offer and is tried again an hour later, not all the time', async () => {
    played.next = [() => { throw new TooSlowHere('This machine has no graphics card and was too slow to finish a playtest in 8 minutes.') }, good, good]
    expect(await checkBases()).toMatch(/^fps builds\. Nobody could play it here\. This machine has no graphics card/)
    expect(baseState('fps')).toMatchObject({ state: 'built', why: expect.stringContaining('too slow') })
    await checkBases(); await checkBases()
    expect(templatesOnDisk()).toEqual(['fps', 'racer', 'runner'])
    expect(await missingKind(PROMPT)).toBeNull()
    expect(baseAlerts(basesView())).toEqual([{ bad: false, title: 'Nobody has opened one starting game', text: expect.stringContaining('no graphics card') }])
    expect(await checkBases()).toBeNull()
    // The machine may have more time by then.
    played.next = [good]
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 61 * 60_000 })
    try { expect(await checkBases()).toMatch(/^fps was built and opened/); expect(await checkBases()).toBeNull() } finally { vi.useRealTimers() }
    expect(state('fps')).toBe('opened')
  })
  test('a launch that does not build has the game looked at again', async () => {
    played.next = [good]
    await checkBases()
    expect(state('fps')).toBe('opened')
    const quiet = silent()
    writeFileSync(path.join(folder('fps'), 'main.js'), 'export default {')
    try { await why(launch.prepareLaunch(draft(), wallet(), 0n)) } finally { writeFileSync(path.join(folder('fps'), 'main.js'), MAIN); quiet.mockRestore() }
    expect(state('fps')).toBeUndefined()
  })
})

test('a manifest that cannot be read, a folder that is gone, and nothing left at all', async () => {
  const at = (id: string, file: string) => path.join(folder(id), file)
  const kept = ['fps', 'racer', 'runner'].map((id) => [id, readFileSync(at(id, 'manifest.json'), 'utf8')] as const)
  const quiet = silent(), before = rows(), later = () => vi.setSystemTime(Date.now() + 31_000)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
  try {
    writeFileSync(at('fps', 'manifest.json'), '{ "template": "fps", ')
    later()
    expect(templatesOnDisk()).toEqual(['racer', 'runner'])
    expect(await why(launch.prepareLaunch(draft(), wallet(), 0n))).toMatchObject({ status: 409, code: 'open_kind' })
    expect(await why(launch.prepareLaunch(draft({ start: 'fps' }), wallet(), 0n))).toMatchObject({ status: 409, code: 'no_start' })
    for (const id of ['racer', 'runner']) rmSync(at(id, 'manifest.json'))
    later()
    expect(templatesOnDisk()).toEqual([])
    expect(await why(launch.prepareLaunch(draft(), wallet(), 0n))).toMatchObject({ status: 503, code: 'no_games' })
    expect(rows()).toEqual(before)
  } finally { for (const [id, text] of kept) writeFileSync(at(id, 'manifest.json'), text); later(); templatesOnDisk(); vi.useRealTimers(); quiet.mockRestore() }
})

describe('it opens by itself', () => {
  test('a new finished game on the disk ends the refusal for its kind', async () => {
    const prompt = 'A cozy farming game where you plant pumpkins and sell the harvest'
    expect(await missingKind(prompt)).toMatchObject({ why: 'kind', wish: 'A farming game' })
    expect(await why(launch.prepareLaunch(draft({ prompt }), wallet(), 0n))).toMatchObject({ status: 409, code: 'open_kind' })
    put('farm')
    try {
      expect(await missingKind(prompt)).toBeNull()
      expect(games.gameById((await launch.prepareLaunch(draft({ prompt }), wallet(), 0n)).gameId)).toMatchObject({ template: 'farm', version_n: 1 })
    } finally { rmSync(folder('farm'), { recursive: true }) }
  })
})

describe('with a model', () => {
  const ODD = 'A shooter in an old mall where every stranger on this planet meets in one mall'
  const start = { template: 'fps', close: true } as const
  const found = () => say(answerTo(ODD, (w) => (/stranger/.test(w) ? { as: 'cannot', id: 'together' } : { as: 'game' })))

  test('what it found and the words did not has to be settled too, and is paid once', async () => {
    expect((await askWithLocks(ODD, start, { mayUseModel: false })).wishes).toEqual([])
    router.replies = [found()]
    const a = await askWithLocks(ODD, start, { mayUseModel: true })
    expect(a.wishes).toMatchObject([{ id: 'together' }])
    expect(a.questions[0]).toMatchObject({ cannot: 'together', quote: a.wishes![0]!.quotes.join(', ') })
    // The launch reads what is known and asks nobody.
    expect(await why(launch.prepareLaunch(draft({ prompt: ODD }), wallet(), 0n))).toMatchObject({ status: 409, code: 'open_wish', message: openIn(a, {})[0]!.text })
    const not = [{ wish: a.wishes![0]!.quotes.join(', '), id: 'together', how: 'instead' as const, instead: 'The player is on their own.' }]
    const p = await launch.prepareLaunch(draft({ prompt: ODD, brief: { game: '', must: [], never: [], coins: [], not } }), wallet(), 0n)
    expect(B.storedBrief(p.gameId)!.not).toEqual(not)
    expect(router.chats).toHaveLength(1)
  })
  test('a text nobody has read is read at the launch, once', async () => {
    router.replies = [found()]
    expect(await why(launch.prepareLaunch(draft({ prompt: ODD }), wallet(), 0n))).toMatchObject({ code: 'open_wish' })
    expect(await why(launch.prepareLaunch(draft({ prompt: ODD }), wallet(), 0n))).toMatchObject({ code: 'open_wish' })
    expect(router.chats).toHaveLength(1)
  })
  test('one that is down opens nothing and locks nobody out', async () => {
    const down = { status: 400, body: { error: { code: 400, message: 'No' } } }
    router.replies = [down, down]
    // What the words find is asked without it.
    expect(await why(launch.prepareLaunch(draft({ prompt: `${PROMPT}, with voice chat` }), wallet(), 0n))).toMatchObject({ code: 'open_wish' })
    expect(router.chats).toHaveLength(0)
    expect(games.gameById((await launch.prepareLaunch(draft(), wallet(), 0n)).gameId)).toMatchObject({ status: 'launching', version_n: 1 })
    expect(router.chats.length).toBeGreaterThan(0)
  })
  test('one that says yes to everything makes nothing possible', async () => {
    const item = (id: string) => ({ id, name: `Better ${id}`, description: 'More health.', price: 50_000, kind: 'unlock', effect: { key: 'health', value: 25 } })
    const tier = (id: string, minHold: number) => ({ id, name: `Level ${id}`, minHold, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [] } })
    const yes = say({ template: 'fps', fit: 'good', items: ['a', 'b', 'c', 'd'].map(item), tiers: [tier('x', 0), tier('y', 250_000), tier('z', 2_000_000)] })
    for (const [prompt, code] of [['poker night with sharks around a green table', 'open_kind'], ['a cozy fishing game on a quiet lake', 'open_kind'], [`${PROMPT}, with voice chat, played with my friends`, 'open_wish']] as const) {
      D.run('DELETE FROM plans'); D.run('DELETE FROM asks')
      router.replies = [yes, say(answerTo(prompt, () => ({ as: 'game' }))), say(answerTo(prompt, () => ({ as: 'game' })))]
      expect([prompt, await why(launch.prepareLaunch(draft({ prompt }), wallet(), 0n))]).toMatchObject([prompt, { code }])
      if (prompt.startsWith('poker')) expect(D.all('SELECT template, fit, source FROM plans')).toContainEqual({ template: 'fps', fit: 'good', source: 'model' })
    }
  })
  test('gibberish stays gibberish, whatever a model says about it', async () => {
    expect(await why(launch.prepareLaunch(draft({ prompt: 'eeee e ee e' }), wallet(), 0n))).toMatchObject({ code: 'open_words' })
  })
})
