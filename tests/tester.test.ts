import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test } from 'vitest'
import { fairKit } from './fair-kit'
import { wallet } from './kit'

// No file that a player can load has the test player in it: not the engine, not a starting game, not a game an AI has
// built, and not a version from before. Our own tests still have it, in test.js and in the engine outside of public/.

const k = await fairKit('tester')
const { bundle, formatViolations, writeBundle } = await import('../src/lib/server/ai/policy')
const { withoutTester } = await import('../src/lib/server/ai/tester')
const V = await import('../src/lib/server/ai/versions')
const { onStage } = await import('../src/lib/server/ai/stage')
const { servePlay } = await import('../src/lib/server/play')
const { serveTry, tryGame } = await import('../src/lib/server/try')
const { templateDir, templatesOnDisk } = await import('../src/lib/server/ai/templates')

const O = 'https://ploot.test', EMPTY = JSON.stringify({ version: 3, sources: [], names: [], mappings: '' })
const work = mkdtempSync(path.join(tmpdir(), 'ploot-tester-'))
afterAll(() => rmSync(work, { recursive: true, force: true }))
let n = 0
const folder = (files: Record<string, string>) => {
  const dir = path.join(work, `g${++n}`)
  for (const [f, text] of Object.entries(files)) { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), text) }
  return dir
}
/** Hands of a test player that somebody can still find in a file. */
const marks = (code: string) => code.match(/\bbot\.(?:active|move|look|hold|press|aimAt|goTo)\b|\bctx\d*\.bot\b|createBot|autopilot/gi) ?? []
const players = async (code: string) => (await withoutTester(code, EMPTY)).code
const game = (setup: string, bot: string, before = '') => `import { defineGame, trooper } from '@ploot/engine'\n${before}\nexport default defineGame({ manifest: {}, setup(ctx) { ctx.hud.say('KEEP'); ${setup} }, ${bot} update() { return 'UPDATE' } })\n`

describe('a game without its test player', () => {
  test.each(templatesOnDisk())('the starting game %s, as a file and as what the site sends', async (id) => {
    const b = await bundle(templateDir(id))
    if ('errors' in b) throw new Error(formatViolations(b.errors))
    expect(marks(b.code)).toEqual([])
    // The races drive with the brain of their computers, so of theirs only the method itself can be seen.
    const method = (code: string) => (/^\s*bot(\d*: \(|\d*\()/m.test(code) ? 1 : 0)
    expect(method(b.code)).toBe(0)
    expect(marks(b.test.code).length + method(b.test.code)).toBeGreaterThan(0)
    expect(b.code.length).toBeLessThan(b.test.code.length)
    // Everything else is the same text, so the same game.
    const was = new Set(b.test.code.split('\n').map((l) => l.trim())), fresh = b.code.split('\n').map((l) => l.trim()).filter((l) => !was.has(l) && !/^import |^\/\//.test(l))
    expect(fresh.length, fresh.slice(0, 5).join('\n')).toBeLessThan(12)
    const src = (await tryGame(id))!.src.split('/')
    const served = await (await serveTry(O, src[4]!, src[5]!, ['main.js'])).text()
    expect(served).toBe(b.code)
    await expect(serveTry(O, src[4]!, src[5]!, ['test.js'])).rejects.toMatchObject({ status: 404 })
    await expect(serveTry(O, src[4]!, src[5]!, ['bot.js'])).rejects.toMatchObject({ status: 404 })
  })

  test.each([
    ['inside defineGame', game('', `bot(ctx) { ctx.bot.press('jump'); solve() },`, `function solve() { return 'SECRET' }`)],
    ['an arrow of its own', game('', 'bot: (ctx) => pilot(ctx),', `const pilot = (c) => { const b = c.bot; b.goTo('SECRET') }`)],
    ['made in setup', game('auto = make(ctx)', 'bot: () => auto?.(),', `let auto = null\nfunction make(ctx) { const { bot } = ctx; return () => bot.press('SECRET') }`)],
    ['a class', game('auto = new Autopilot(ctx)', 'bot() { auto.step() },', `let auto\nclass Autopilot { constructor(ctx) { this.b = ctx.bot } step() { this.b.press('SECRET') } }`)],
    ['kept in the state', game('state = { a: 1, pilot: make(ctx), z: 2 }; state.other = make(ctx)', 'bot() { state.pilot(); state.other() },', `let state\nconst make = (ctx) => () => ctx.bot.hold('SECRET')`)],
    ['the one of the engine', game(`auto = ctx.bot.active ? trooper(ctx, { goal: 'SECRET' }) : null`, 'bot() { auto?.() },', 'let auto')],
    ['behind a question', game(`if (ctx.bot.active) { ctx.way = ['SECRET'] } else ctx.input.lock(); ctx.x = ctx.bot.active && 'SECRET'; if (!ctx.bot.active || ctx.y) ctx.z = 1; else ctx.z = 'SECRET'`, 'bot() {},')],
    ['a definition put together before', `import { defineGame } from '@ploot/engine'\nconst base = { bot(ctx) { ctx.bot.press('SECRET') }, }\nconst def = { ...base, setup: () => 'KEEP', update: () => 'UPDATE' }\nexport default defineGame(def)\n`],
    ['last, with a comma', `import { defineGame } from '@ploot/engine'\nexport default defineGame({ setup() { return 'KEEP' }, update: () => 'UPDATE', bot(ctx) { ctx.bot.press('SECRET') }, })\n`],
  ])('it can stand in many places: %s', async (_, code) => {
    const dir = folder({ 'main.js': code }), b = await bundle(dir)
    if ('errors' in b) throw new Error(formatViolations(b.errors))
    expect(b.test.code).toContain('SECRET')
    expect(b.code).not.toContain('SECRET')
    expect(marks(b.code)).toEqual([])
    expect(b.code).toContain('KEEP'); expect(b.code).toContain('UPDATE')
  })

  test('what only looks like it stays', async () => {
    const code = await players(game('', `bot(ctx) { ctx.bot.press('x') },`, `export const list = [{ bot: true, seat: { bot: 1 } }]\nexport const people = (k) => list.filter((s) => !s.seat.bot).length + k.bot.active\nexport const field = { hold: 1, move: () => 'M' }`))
    expect(code).toContain('!s.seat.bot'); expect(code).toContain('bot: true'); expect(code).toContain('"M"')
  })

  test('a build that uses it where players come is refused, and says where', async () => {
    const dir = folder({ 'main.js': `import { defineGame } from '@ploot/engine'\nimport { help } from './help.js'\nexport default defineGame({ update(ctx) { help(ctx) } })\n`, 'help.js': `// one\n// two\nexport function help(ctx) {\n  ctx.bot.press('jump')\n}\n` })
    const b = await bundle(dir)
    expect(b).toMatchObject({ errors: [{ file: 'help.js', line: 4, message: expect.stringContaining('players') }] })
  })

  test('a stack leads back to the source from both files', async () => {
    const dir = folder({ 'main.js': `import { defineGame } from '@ploot/engine'\nimport { hit } from './deep/hit.js'\nexport default defineGame({ update: hit, bot(ctx) { ctx.bot.press('x') } })\n`, 'deep/hit.js': '\n\nexport const hit = () => nothing.here\n' }), b = await bundle(dir)
    if ('errors' in b) throw new Error('should bundle')
    writeBundle(dir, b)
    const { mapStack } = await import('../src/lib/server/ai/policy')
    for (const [name, code] of [['main', b.code], ['test', b.test.code]] as const) {
      const line = code.split('\n').findIndex((l) => l.includes('nothing.here')) + 1
      expect(mapStack(`at hit (http://127.0.0.1:1/api/play/g/2/${name}.js:${line}:19)`, dir)).toBe('at hit (deep/hit.js:3)')
    }
  })
})

test('the engine for players has no test player, and the other one never lies in public/', () => {
  const files = readdirSync('public/engine/v1').filter((f) => f.endsWith('.js'))
  expect(files.length).toBeGreaterThan(0)
  for (const f of files) {
    const [a, b] = [readFileSync(`public/engine/v1/${f}`, 'utf8'), readFileSync(`engine-test/v1/${f}`, 'utf8')]
    // The question of the address bar, and the player that wanders about in games without a bot of their own.
    for (const mark of [/get\(["'`]bot["'`]\)/, /press\(["'`]dodge["'`]\)|botPress\(["'`]dodge["'`]\)/]) { expect(b, f).toMatch(mark); expect(a, f).not.toMatch(mark) }
    expect(a.length).toBeLessThan(b.length)
  }
  expect(readdirSync('public', { recursive: true }).map(String).filter((f) => /engine-test|(^|[\\/])(bot|test)\.js$/.test(f))).toEqual([])
})

describe('versions', () => {
  const file = (id: string, name: string) => path.join(V.versionDir(id, k.row(id).version_n!), name)
  const sent = async (id: string, name: string) => (await servePlay(O, id, String(k.row(id).version_n), [name])).text()
  const OLD = game('auto = make(ctx)', 'bot: () => auto?.(),', `let auto = null\nfunction make(ctx) { return () => ctx.bot.press('SECRET') }`)

  test('a new one gets both files, and players only main.js', async () => {
    const g = await k.game({}, { buyers: [wallet()] }), src = path.join(work, 'built')
    cpSync(templateDir('dash'), src, { recursive: true, filter: (f) => !f.endsWith('.md') })
    const out = V.versionDir(g.id, k.row(g.id).version_n!), r = await V.build(src, out, g.id)
    expect(r).toHaveProperty('manifest')
    expect(readdirSync(out)).toEqual(expect.arrayContaining(['main.js', 'main.js.map', 'test.js', 'test.js.map']))
    expect(marks(readFileSync(path.join(out, 'test.js'), 'utf8')).length).toBeGreaterThan(0)
    expect(marks(await sent(g.id, 'main.js'))).toEqual([])
    for (const no of ['test.js', 'test.js.map', 'main.js.map', 'renewed.json', 'src']) await expect(sent(g.id, no), no).rejects.toMatchObject({ status: 404 })
    expect(V.renewedAt(g.id, 1)).toBeNull()
    expect(V.mainOf({ game_id: g.id, version_n: 1, started_at: 0 })).toBe('main.js')
  })

  test('one from before gets a file for players the moment somebody opens it, and browsers load it anew', async () => {
    const g = await k.game({}, { buyers: [wallet()] })
    writeFileSync(file(g.id, 'main.js'), OLD)
    k.run('INSERT INTO fair_versions(game_id, n, code, same, at) VALUES(?,1,?,1,?)', g.id, 'x', Date.now())
    const before = Date.now() - 1000, made = k.get<{ at: number }>('SELECT created_at at FROM versions WHERE game_id = ?', g.id)!.at
    k.pass(60_000)
    // All at once, as after an update of the site.
    const [page, code] = await Promise.all([sent(g.id, 'index.html'), sent(g.id, 'main.js'), sent(g.id, 'main.js')])
    expect(code).not.toContain('SECRET'); expect(code).toContain('KEEP')
    expect(readFileSync(file(g.id, 'test.js'), 'utf8')).toBe(OLD)
    const at = V.renewedAt(g.id, 1)!
    expect(at).toBeGreaterThan(made)
    expect(page).toContain(`import('./main.js?${at}')`)
    expect(existsSync(file(g.id, '.renewing'))).toBe(false)
    // Tapes from before belong to the file that was there then.
    const visit = (started_at: number) => V.mainOf({ game_id: g.id, version_n: 1, started_at })
    expect([visit(before), visit(at + 1)]).toEqual(['test.js', 'main.js'])
    // The worker tests it once more, and there is nothing left to do.
    expect(k.all('SELECT 1 FROM fair_versions WHERE game_id = ?', g.id)).toEqual([])
    expect(await V.renew(g.id, 1)).toBe(false)
    await expect(sent(g.id, 'test.js')).rejects.toMatchObject({ status: 404 })
  })

  test('a computer that went off half way does no harm', async () => {
    for (const half of ['nothing', 'test.js', 'both']) {
      const g = await k.game({}, { buyers: [wallet()] })
      writeFileSync(file(g.id, 'main.js'), half === 'both' ? await players(OLD) : OLD); writeFileSync(file(g.id, '.renewing'), '')
      if (half !== 'nothing') writeFileSync(file(g.id, 'test.js'), OLD)
      expect(await V.renew(g.id, 1)).toBe(true)
      expect(readFileSync(file(g.id, 'test.js'), 'utf8')).toBe(OLD)
      expect(await sent(g.id, 'main.js')).not.toContain('SECRET')
      expect(existsSync(file(g.id, '.renewing'))).toBe(false)
    }
  })

  test('the worker does all of them, and one that cannot be read stops nobody', async () => {
    const [a, b, c] = [await k.game({}, { buyers: [wallet()] }), await k.game({}, { buyers: [wallet()] }), await k.game({}, { buyers: [wallet()] })]
    writeFileSync(file(a.id, 'main.js'), OLD); writeFileSync(file(b.id, 'main.js'), 'this is { no code'); writeFileSync(file(c.id, 'main.js'), OLD)
    expect(await V.renewVersions()).toMatch(/versions from before/)
    for (const g of [a, c]) expect(readFileSync(file(g.id, 'main.js'), 'utf8')).not.toContain('SECRET')
    expect(readFileSync(file(b.id, 'main.js'), 'utf8')).toBe('this is { no code')
  })
})

test('our own stage opens test.js with the engine that has it, and a player gets main.js', async () => {
  const b = await bundle(templateDir('blocks'))
  if ('errors' in b) throw new Error('should bundle')
  const dir = folder({ 'manifest.json': readFileSync(path.join(templateDir('blocks'), 'manifest.json'), 'utf8') })
  writeBundle(dir, b)
  appendFileSync(path.join(dir, 'main.js'), '\nglobalThis.which = "main"\n'); appendFileSync(path.join(dir, 'test.js'), '\nglobalThis.which = "test"\n')
  const seen = await onStage('tester', dir, { viewport: { width: 640, height: 360 } }, undefined, async ({ context, url }) => {
    const out: unknown[] = []
    for (const how of ['bot', undefined, 'again', 'before'] as const) {
      const page = await context.newPage(), asked: string[] = []
      page.on('request', (r) => { const p = new URL(r.url()).pathname; if (p.startsWith('/engine/')) asked.push(p) })
      await page.goto(url(how))
      const frame = page.frames().find((f) => f !== page.mainFrame())!
      // With a tape the game comes later, so its page is asked instead.
      const main = how === 'bot' || !how ? 'globalThis.which' : `document.documentElement.outerHTML.match(/import\\('\\.\\/(\\w+)\\.js'\\)/)?.[1]`
      for (let i = 0; i < 200 && !(await frame.evaluate(main) && asked.length); i++) await page.waitForTimeout(50)
      out.push([how, await frame.evaluate(main), asked])
      await page.close()
    }
    return out
  })
  expect(seen).toEqual([['bot', 'test', ['/engine/test/v1/engine-blocky.js']], [undefined, 'main', ['/engine/v1/engine-blocky.js']], ['again', 'main', ['/engine/v1/engine-blocky.js']], ['before', 'test', ['/engine/v1/engine-blocky.js']]])
}, 120_000)
