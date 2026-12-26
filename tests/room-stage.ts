import { existsSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import * as esbuild from 'esbuild'
import { chromium, type Frame, type Page } from 'playwright-core'
import { macOf, roomsKey } from '../rooms/key'
import { formatFacts, pretendSite } from '../rooms/kit/bench'
import { startProgram } from '../rooms/server'
import type { MatchFormat } from '../src/lib/match'
import { waysOf, type Facts, type Together } from '../src/lib/rooms'
import { bundle, readManifest } from '../src/lib/server/ai/policy'
import { CONNECTIONS, gameCsp, SANDBOX } from '../src/lib/server/ai/shell'
import { TESTER_FILES } from '../src/lib/server/ai/stage'
import { childEnv } from '../src/lib/server/env'
import { gameHtml } from '../src/lib/server/play'

// Several real browser pages in one room of the real rooms program, over real sockets. Only the site around it is
// pretended: it signs tickets and plays no part in the match. Needs public/engine/v1: npm run engine.

const root = path.resolve(import.meta.dirname, '..'), wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const TYPES: Record<string, string> = { '.js': 'text/javascript', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg' }
// The game itself, and a way for the test to look into it.
const LOOK = `import game from './game.js'
const { setup } = game
export default Object.assign(game, { setup(ctx) { globalThis.ctx = ctx; return setup.call(game, ctx) } })`

export interface StageOptions { game?: string; kind?: string; dials?: Record<string, number>; /** Numbers of the game that are no dials. */ params?: Record<string, number>; minutes?: number; ping?: number; view?: { width: number; height: number }; most?: number; /** Ways to play that a creator has shaped, in place of the one of the manifest. */ formats?: MatchFormat[] }
export type Sitter = Awaited<ReturnType<Awaited<ReturnType<typeof openStage>>['sit']>>

export async function openStage({ game = 'racer', kind, dials = {}, params, minutes = 0, ping = 0, view = { width: 960, height: 540 }, most, formats }: StageOptions = {}) {
  if (!existsSync(path.join(root, 'engine-test/v1/engine.js'))) throw new Error('Run "npm run engine" first')
  const source = path.join(root, 'games/templates', game), read = readManifest(source), built = await bundle(source)
  if ('error' in read) throw new Error(read.error)
  if ('errors' in built) throw new Error(built.errors.map((e) => e.message).join('\n'))
  const { manifest } = read, mine = (manifest.rooms ?? []).find((r) => !kind || (r.way === 'team' ? 'team' : r.as ?? 'race') === kind)
  if (!mine) throw new Error('This game has no such way in its manifest')
  const way = waysOf({ way: mine.way, ...(mine.way === 'versus' && { as: mine.as ?? 'race' }) } as Together, [mine], 'works').ways[0]!
  const facts: Facts = formats ? { ...formatFacts(formats, minutes), settings: { dials, look: {}, minutes } as Facts['settings'] } : { version: 1, settings: { dials, look: {}, minutes } as Facts['settings'], ways: [{ way: way.way, as: way.as, most: most ?? way.most, side: way.side, bots: way.bots }] }

  const page = (await esbuild.build({ entryPoints: [path.join(import.meta.dirname, 'room-page.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: 'es2024', tsconfig: path.join(root, 'tsconfig.json'), logLevel: 'silent' })).outputFiles[0]!.text
  const play = '/api/play/test/1/', key = roomsKey('only for tests'), site = pretendSite(macOf(key), Date.now, Date.now() % 1e6)
  let origin = ''
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x'), send = (status: number, type: string, body: string | Buffer, more = {}) => res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', ...more }).end(body)
    if (url.pathname === '/') return send(200, 'text/html', `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><style>html,body{margin:0;height:100%;overflow:hidden}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe sandbox="${SANDBOX}" allow="autoplay"></iframe>`)
    if (url.pathname === `${play}index.html`) return send(200, 'text/html; charset=utf-8', gameHtml(origin, manifest.title, manifest.theme.fog, 'n', manifest.look, true, undefined, undefined, url.searchParams.has('bot') ? TESTER_FILES : {}), { 'Content-Security-Policy': gameCsp(origin, 'n'), 'Connection-Allowlist': CONNECTIONS })
    if (url.pathname === `${play}main.js`) return send(200, 'text/javascript', LOOK)
    if (url.pathname === `${play}game.js`) return send(200, 'text/javascript', built.code)
    if (url.pathname === `${play}test.js`) return send(200, 'text/javascript', LOOK.replace('./game.js', './game-test.js'))
    if (url.pathname === `${play}game-test.js`) return send(200, 'text/javascript', built.test.code)
    if (params && url.pathname === `${play}manifest.json`) return send(200, 'application/json', JSON.stringify({ ...manifest, params: { ...manifest.params, ...params } }))
    for (const [prefix, dir] of [[play, source], ['/engine/test/', path.join(root, 'engine-test')], ['/engine/', path.join(root, 'public/engine')], ['/game-assets/', path.join(root, 'public/game-assets')]] as const) {
      const file = path.resolve(dir, decodeURIComponent(url.pathname.slice(prefix.length)))
      if (url.pathname.startsWith(prefix) && file.startsWith(dir + path.sep) && existsSync(file)) return send(200, TYPES[path.extname(file)] ?? 'application/octet-stream', readFileSync(file))
    }
    send(404, 'text/plain', 'Not found')
  })
  await new Promise<void>((r) => { server.listen(0, '127.0.0.1', r) })
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const program = await startProgram({ key, origins: [origin], port: 0 })
  const browser = await chromium.launch({ channel: 'chrome', headless: true, env: childEnv(), args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] })
  let count = 0

  async function sit(o: { ping?: number; bot?: boolean; room?: string; /** Friends who came together, and the way to play they want. */ party?: string; wants?: string; /** A telephone of this size. */ phone?: { width: number; height: number } } = {}) {
    const n = count++, person = `person-${site.word(16)}`
    const context = await browser.newContext({ viewport: o.phone ?? view, ...(o.phone && { hasTouch: true, isMobile: true }) })
    // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
    await context.addInitScript("Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }")
    // tsx gives functions that go into a page a helper that is not there.
    await context.addInitScript('globalThis.__name = (f) => f')
    await context.route('**/*', (route) => (route.request().url().startsWith(`${origin}/`) || /^(data|blob):/.test(route.request().url()) ? route.continue() : route.abort()))
    const tab: Page = await context.newPage(), problems: string[] = []
    tab.on('pageerror', (e) => problems.push(e.message))
    tab.on('console', (m) => { if (m.type() === 'error') problems.push(m.text()) })
    await tab.exposeFunction('ticket', (room: string | null) => site.seal(site.ticket(facts, { p: person, animal: n * 5, met: 'open', way: facts.ways[0]!.way, room: room ?? o.room ?? null, game: 'test', ...(formats && { party: o.party ?? null, wants: o.wants ?? null }) })))
    await tab.goto(`${origin}/`)
    const known = { symbol: 'TEST', player: { balance: 0, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: [], badges: [], inventory: {} }, items: [], tiers: [], muted: true, practice: false, spots: [], rules: [] }
    await tab.evaluate(([k, src, setup]) => { window.known = k as never; const s = document.createElement('script'); s.textContent = `const SETUP = ${setup}\n${src}`; document.head.append(s) }, [known, page, JSON.stringify({ socket: `ws://127.0.0.1:${program.port}/rooms`, frame: `${play}index.html${o.bot === false ? '' : '?bot=1'}`, ping: o.ping ?? ping })] as const)
    const frame = (): Frame => { const f = tab.frames().find((x) => x !== tab.mainFrame()); if (!f) throw new Error('The game has no window'); return f }
    const me = {
      n, tab, problems, frame,
      /** What the page around the game has seen. */
      get: () => tab.evaluate(() => { const { seat, code, info, ready, overs, results, proofs, asks, errors, closed, up, down, match, connected, perf } = window.room; return { seat, code, info, ready, overs, results, proofs, asks, errors, closed, up, down, match, connected, perf } }),
      /** Runs code in the window of the game. ctx is there. */
      look: <T, A>(fn: (a: A) => T, a?: A) => frame().evaluate(fn as never, a) as Promise<T>,
      async prove() { const n = await tab.evaluate(() => window.room.proofs.length); await tab.evaluate(() => window.room.prove()); await until(async () => await tab.evaluate(() => window.room.proofs.length) > n, 5000); return (await me.get()).proofs.at(-1)! },
      leave: () => tab.evaluate(() => window.room.leave()), cut: () => tab.evaluate(() => window.room.cut()),
      close: () => context.close(),
    }
    return me
  }
  return {
    facts, program, sit,
    ask: (id: string) => program.lobby.matches([id], performance.now())[0] ?? null,
    async close() { await browser.close().catch(() => {}); await program.stop(0, AbortSignal.abort(), 0).catch(() => {}); server.closeAllConnections(); server.close() },
  }
}
export async function until(what: () => Promise<boolean>, most = 20_000) { for (const end = Date.now() + most; !await what().catch(() => false);) { if (Date.now() > end) return false; await wait(100) } return true }
export { wait }
