import { randomBytes } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { constants, setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import { chromium, type Browser, type Frame, type Page } from 'playwright-core'
import sharp from 'sharp'
import { gameRule, parseGameMessage, widestScore, type GameRule, type GameSetup, type GameToHost } from '../src/lib/bridge'
import { bundle, formatViolations, readManifest, scanSource } from '../src/lib/server/ai/policy'
import { CONNECTIONS, gameCsp, SANDBOX } from '../src/lib/server/ai/shell'
import { TESTER_FILES } from '../src/lib/server/ai/stage'
import { childEnv } from '../src/lib/server/env'
import { gameHtml } from '../src/lib/server/play'
import { standIn } from '../src/lib/server/signs'
import { ruleSchema, type GameLook, type GamePlayer, type Item, type Manifest, type Tier } from '../src/lib/types'
import { buildEngine, enginePath, engineRoot, testerPath, testerRoot } from './build-engine'

// On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
const NO_MOUSE_LOCK = "Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }"

// Plays every template the way a visitor gets it: same page, same policy, same
// sandbox, on the engine its look asks for, with a stand-in for the Ploot page around it. Fails on any error,
// a blank picture or a run that never starts. Pictures go to data/shots.
//
//   npm run templates:check                 all templates
//   npm run templates:check -- fps          one template
//   npm run templates:check -- --dir path   any folder with a game in it
//   options: --seconds 20  --no-build  --desktop
//            --plain       without the rules of a creator, which are there otherwise
//            --dials       plays every dial at its lowest and its highest value, a few minutes per template
//            --only grenades,rounds   with --dials: only these
//            --light night,rain   plays at this time of day and in this weather

const root = path.resolve(import.meta.dirname, '..')
const args = process.argv.slice(2)
const flag = (n: string) => args.includes(`--${n}`)
const value = (n: string) => { const i = args.indexOf(`--${n}`); return i < 0 ? undefined : args[i + 1] }
const [time, weather] = (value('light') ?? '').split(',') as [Manifest['theme']['time'] | undefined, Manifest['theme']['weather'] | undefined]
const PLAIN: GameSetup = { dials: {}, look: { ...(time && { time }), ...(weather && { weather }) }, minutes: 2 }
const seconds = Number(value('seconds') ?? 20)
const shots = path.join(root, 'data/shots')

const DESKTOP = { name: 'desktop', viewport: { width: 1280, height: 720 }, options: {} }
const PHONE = { name: 'phone', viewport: { width: 390, height: 844 }, options: { deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36' } }

const ITEMS: Item[] = [
  { id: 'dmg', name: 'Hot rounds', description: 'Every hit does 25 percent more damage.', price: 60_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } },
  { id: 'spd', name: 'Light boots', description: 'Move 10 percent faster, always.', price: 45_000, kind: 'unlock', effect: { key: 'speed', value: 1.1 } },
  { id: 'hp', name: 'Thick plating', description: 'Start every run with 40 more health.', price: 50_000, kind: 'unlock', effect: { key: 'health', value: 40 } },
  { id: 'life', name: 'Extra life', description: 'One more try in your next run.', price: 25_000, kind: 'consumable', effect: { key: 'lives', value: 1 } },
  { id: 'boost', name: 'Double shift', description: 'Score 20 percent more in your next run.', price: 20_000, kind: 'consumable', effect: { key: 'score', value: 1.2 } },
  { id: 'look', name: 'Night shift suit', description: 'A darker look. Changes nothing else.', price: 80_000, kind: 'cosmetic', effect: { key: 'skin', value: 2 } },
]
const TIERS: Tier[] = [
  { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } },
  { id: 'regular', name: 'Regular', minHold: 100_000, perks: { scoreMultiplier: 1.1, extraLives: 0, discount: 10, unlocks: [], items: [] } },
  { id: 'owner', name: 'Owner', minHold: 1_000_000, perks: { scoreMultiplier: 1.25, extraLives: 1, discount: 25, unlocks: ['gold'], items: [] } },
]
const PLAYER: GamePlayer = { balance: 184_250, tier: TIERS[1]!, groups: ['Regulars'], badges: [], inventory: { spd: 1, life: 1 } }
/** One rule for everything the engine can do by itself, a few seconds apart so that a picture shows them. */
const RULES: GameRule[] = (flag('plain') ? [] : [
  { when: { on: 'start' }, then: [{ do: 'say', text: 'Welcome back, regulars' }] },
  { when: { on: 'start' }, then: [{ do: 'points', points: 500 }] },
  { when: { on: 'seconds', seconds: 5 }, then: [{ do: 'boost', what: 'speed', times: 1.4, seconds: 9 }, { do: 'boost', what: 'damage', times: 2, seconds: 12 }] },
  { when: { on: 'seconds', seconds: 5 }, then: [{ do: 'score', times: 2, seconds: 10 }, { do: 'badge', name: 'Five seconds' }], limit: { times: 1, per: 'ever' } },
  { when: { on: 'seconds', seconds: 6 }, then: [{ do: 'life', lives: 1 }, { do: 'heal', percent: 50 }] },
  { when: { on: 'seconds', seconds: 7 }, then: [{ do: 'pack' }] },
  { when: { on: 'seconds', seconds: 13 }, then: [{ do: 'look', time: 'night', weather: 'rain' }] },
  { when: { on: 'end' }, then: [{ do: 'say', text: 'See you tomorrow' }] },
]).map((r, i) => gameRule(ruleSchema.parse({ id: `r${i}`, ...r })))
const SPOTS = [{ id: 'menu', place: 'menu', title: 'Card packs', line: 'Open a pack of collectible cards.' }]

interface Entry { id: string; dir: string; manifest: Manifest; code: string; /** The same with the test player. */ test: string }

const MIME: Record<string, string> = { '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg' }

function serve(entries: Map<string, Entry>) {
  let origin = ''
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x')
    const send = (status: number, type: string, body: string | Buffer, extra: Record<string, string> = {}) => res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin', 'X-Content-Type-Options': 'nosniff', ...extra }).end(body)
    const file = (base: string, rel: string) => {
      const full = path.resolve(base, decodeURIComponent(rel))
      if (!full.startsWith(path.resolve(base) + path.sep) || !statSync(full, { throwIfNoEntry: false })?.isFile()) return send(404, 'text/plain', 'Not found')
      send(200, MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream', readFileSync(full))
    }
    if (url.pathname === '/host') return send(200, 'text/html; charset=utf-8', hostHtml(`/api/play/${url.searchParams.get('id')}/test/index.html${url.searchParams.get('q') ?? ''}`))
    const play = url.pathname.match(/^\/api\/play\/([\w-]+)\/test\/(.+)$/)
    if (play) {
      const e = entries.get(play[1]!), nonce = randomBytes(16).toString('base64')
      if (!e) return send(404, 'text/plain', 'Not found')
      const csp = { 'Content-Security-Policy': gameCsp(origin, nonce), 'Connection-Allowlist': CONNECTIONS }
      if (play[2] === 'index.html') return send(200, 'text/html; charset=utf-8', gameHtml(origin, e.manifest.title, e.manifest.theme.fog, nonce, e.manifest.look, true, undefined, undefined, url.searchParams.has('bot') ? TESTER_FILES : {}), csp)
      if (play[2] === 'main.js' || play[2] === 'test.js') return send(200, MIME['.js']!, play[2] === 'main.js' ? e.code : e.test, csp)
      return file(e.dir, play[2]!)
    }
    for (const [p, dir] of [['/engine/test/', testerRoot], ['/engine/', engineRoot], ['/game-assets/', path.join(root, 'public/game-assets')]] as const) if (url.pathname.startsWith(p)) return file(dir, url.pathname.slice(p.length))
    send(404, 'text/plain', 'Not found')
  })
  return new Promise<{ origin: string; close: () => void }>((resolve) => server.listen(0, '127.0.0.1', () => { origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; resolve({ origin, close: () => { server.closeAllConnections(); server.close() } }) }))
}

const hostHtml = (src: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff}iframe{border:0;width:100vw;height:100dvh;display:block}</style>
<iframe id="game" sandbox="${SANDBOX}" allow="autoplay; fullscreen; gamepad"></iframe>
<script>
const frame = document.getElementById('game'); let inbox = []
addEventListener('message', (e) => { if (e.source === frame.contentWindow) inbox.push(e.data) })
window.take = () => { const x = inbox; inbox = []; return JSON.stringify(x) }
window.send = (m) => frame.contentWindow.postMessage(m, '*')
frame.src = ${JSON.stringify(src).replace(/</g, '\\u003c')}
</script>`

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Speaks for the Ploot page and collects everything that went wrong. */
class Host {
  problems: string[] = []
  seen: GameToHost[] = []
  perf: { fps: number; low: number; drawCalls: number; triangles: number }[] = []
  player: GamePlayer = structuredClone(PLAYER); private seed = 1
  constructor(readonly page: Page, private origin: string, private label: string, private setup: GameSetup) {
    page.on('pageerror', (e) => this.fail(`uncaught: ${e.message}\n${e.stack ?? ''}`))
    page.on('console', (m) => { if (m.location().url.endsWith('favicon.ico')) return; if (m.type() === 'error' || /shader|WebGL: INVALID|GL_INVALID/i.test(m.text())) this.fail(`console: ${m.text().slice(0, 1500)}`) })
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('favicon.ico')) this.fail(`missing file: ${new URL(r.url()).pathname}`) })
    page.on('request', (r) => { const u = r.url(); if (!u.startsWith(this.origin) && !u.startsWith('data:') && !u.startsWith('blob:')) this.fail(`request to the outside: ${u.slice(0, 120)}`) })
  }
  fail(m: string) { if (!this.problems.includes(m) && this.problems.length < 12) this.problems.push(m) }
  send(m: unknown) { return this.page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m) }
  async pump() {
    for (const raw of JSON.parse(await this.page.evaluate(() => (window as unknown as { take(): string }).take())) as unknown[]) {
      // Tapes lose their bytes on the way out of the page. again-check.ts is for those.
      if ((raw as { t?: unknown } | null)?.t === 'tape') continue
      const m = parseGameMessage(raw)
      if (!m) { this.fail(`message the host does not accept: ${JSON.stringify(raw).slice(0, 200)}`); continue }
      this.seen.push(m)
      if (m.t === 'error') this.fail(`${m.phase} error: ${m.message}\n${m.stack.split('\n').slice(0, 6).join('\n')}`)
      if (m.t === 'perf') this.perf.push(m)
      if (m.t === 'hello') await this.send({ t: 'setup', ...this.setup, signs: await standIn() })
      if (m.t === 'ready') await this.send({ t: 'init', v: 1, symbol: 'TEST', player: this.player, items: ITEMS, tiers: TIERS, muted: true, practice: false, spots: SPOTS, rules: RULES })
      if (m.t === 'play') await this.send({ t: 'seed', seed: this.seed++ })
      if (m.t === 'rule') await this.send({ t: 'given', ruleId: m.ruleId, text: 'You got the badge Five seconds' })
      if (m.t === 'buy') {
        const known = ITEMS.some((i) => i.id === m.itemId)
        if (known) { this.player.inventory[m.itemId] = (this.player.inventory[m.itemId] ?? 0) + 1; await this.send({ t: 'player', player: this.player }) }
        await this.send({ t: 'purchase', requestId: m.requestId, ok: known, reason: known ? undefined : 'Unknown item' })
      }
    }
  }
  async until(t: GameToHost['t'], ms: number) { const end = Date.now() + ms; while (Date.now() < end) { await this.pump(); if (this.seen.some((m) => m.t === t)) return true; await sleep(60) } return false }
  /** What the engine wrote down about moments and rules, as "key:times" words. */
  notes(what: 'moments' | 'rules') { return this.frame!.evaluate((k) => (document.querySelector('.cg') as HTMLElement).dataset[k] ?? '', what) }
  get frame(): Frame | undefined { return this.page.frames().find((f) => f !== this.page.mainFrame()) }
  async shot(name: string) { const file = path.join(shots, `${this.label}-${name}.jpg`); await this.page.screenshot({ path: file, type: 'jpeg', quality: 88 }); return file }
  /** How much the 3D picture varies. A blank canvas scores near zero. The engine draws after the callback, so it waits for that. */
  async variety() {
    const url = await this.frame?.evaluate(() => new Promise<string>((done) => { const r = new ResizeObserver(() => { r.disconnect(); const c = document.querySelector('canvas.cg-canvas') as HTMLCanvasElement | null, o = document.createElement('canvas'); o.width = 96; o.height = 54; if (!c) return done(''); o.getContext('2d')!.drawImage(c, 0, 0, 96, 54); done(o.toDataURL('image/png')) }); r.observe(document.documentElement) }))
    if (!url) return 0
    const s = await sharp(Buffer.from(url.slice(22), 'base64')).stats()
    return Math.max(...s.channels.slice(0, 3).map((c) => c.stdev))
  }
}

async function check(browser: Browser, origin: string, e: Entry, device: typeof DESKTOP | typeof PHONE, one?: { label: string; setup: GameSetup }) {
  const label = one?.label ?? (device === DESKTOP ? e.id : `${e.id}-${device.name}`)
  const problems: string[] = []
  const lines: string[] = []
  const open = async (q: string) => { const ctx = await browser.newContext({ viewport: device.viewport, ...device.options }); await ctx.addInitScript(NO_MOUSE_LOCK); const page = await ctx.newPage(); const h = new Host(page, origin, label, one?.setup ?? PLAIN); const t = Date.now(); await page.goto(`${origin}/host?id=${e.id}&q=${encodeURIComponent(q)}`); const ok = await h.until('ready', Math.max(20, e.manifest.match?.load ?? 0) * 1000); if (!ok) h.fail('the game never became ready'); return { ctx, h, ms: Date.now() - t, ok } }

  // Menus by hand, like a person who opens the game and looks around.
  const menus = async () => {
    const { ctx, h, ms, ok } = await open('')
    try {
      lines.push(`ready in ${ms} ms`)
      if (!ok) { await h.shot('failed'); return }
      await sleep(900); await h.pump(); await h.shot('title')
      const f = h.frame!
      const shop = f.locator('[data-a=shop]').first()
      // A game that sells nothing hides the button itself. Without any button this still waits, and fails.
      if (await shop.count() && !(await shop.isVisible())) lines.push('sells nothing')
      else {
        await shop.click({ timeout: 5000 }); await sleep(500); await h.shot('shop')
        await f.locator('[data-a=buy]').first().click({ timeout: 5000 }); await sleep(400); await h.pump(); await sleep(300)
        if (!(await f.locator('.cg-item button.own').count())) h.fail('a bought item does not show as owned')
        await f.locator('[data-a=close]').first().click()
      }
      await f.locator('[data-a=play]').first().click()
      if (!(await h.until('runStart', 3000))) h.fail('Play did not start a run')
      await sleep(1000); await h.pump()
      await h.page.keyboard.press('Escape'); await sleep(500)
      if (device === DESKTOP) { if (!(await f.locator('[data-a=resume]').count())) h.fail('Escape did not pause the game'); await h.shot('pause') }
    } catch (x) { h.fail(`menus: ${(x as Error).message.split('\n')[0]}`); await h.shot('failed').catch(() => {}) } finally { problems.push(...h.problems); await ctx.close() }
  }
  // A whole run played by the bot.
  const play = async () => {
    const { ctx, h, ok } = await open(`?bot=1&limit=${seconds}`)
    try {
      if (!ok) return
      if (!(await h.until('runStart', 6000))) { h.fail('no run started in bot mode'); await h.shot('failed'); return }
      const start = Date.now(), at = [0.12, 0.35, 0.6, 0.88]
      let variety = 0
      for (let i = 0; i < at.length; i++) { while (Date.now() - start < at[i]! * seconds * 1000 && !h.seen.some((m) => m.t === 'runEnd')) { await h.pump(); await sleep(80) } if (h.seen.some((m) => m.t === 'runEnd')) break; variety = Math.max(variety, await h.variety()); if (!one || i === 2) await h.shot(`play${i + 1}`) }
      if (!(await h.until('runEnd', seconds * 1500 + 8000))) h.fail('the run never ended')
      const moments = await h.notes('moments'), rules = await h.notes('rules')
      if (!one) { await sleep(2700); await h.pump(); await h.shot('over') }
      const end = h.seen.find((m) => m.t === 'runEnd')
      if (variety < 8) h.fail(`the picture is blank (variety ${variety.toFixed(1)})`)
      if (end?.t === 'runEnd') { lines.push(`score ${end.score} in ${(end.durationMs / 1000).toFixed(1)} s`); if (end.score > widestScore(e.manifest.scoring, RULES, end.durationMs / 1000 + 2)) h.fail('the score is above what the server takes') }
      lines.push(`moments ${moments || 'none'}`)
      const missed = RULES.filter((r) => (r.when.on !== 'seconds' || r.when.seconds < seconds - 1) && !rules.includes(`${r.id}:`))
      if (missed.length && seconds > 9 && end?.t === 'runEnd' && end.durationMs > seconds * 950) h.fail(`rules that never ran: ${missed.map((r) => r.id).join(', ')}`)
      if (!one && end?.t === 'runEnd' && end.durationMs > 6000 && RULES.length && !h.seen.some((m) => m.t === 'rule')) h.fail('a rule that gives a badge was not reported')
      const p = h.perf.at(-1)
      if (p) lines.push(`${p.fps} fps (lowest ${Math.min(...h.perf.map((x) => x.low))}), ${Math.max(...h.perf.map((x) => x.drawCalls))} draw calls, ${Math.round(Math.max(...h.perf.map((x) => x.triangles)) / 1000)}k triangles`)
    } catch (x) { h.fail(`play: ${(x as Error).message.split('\n')[0]}`) } finally { problems.push(...h.problems); await ctx.close() }
  }
  // A realistic game takes a whole graphics card, so its pages open one after the other.
  if (one) await play(); else if (e.manifest.look === 'real') { await menus(); await play() } else await Promise.all([menus(), play()])
  return { label, problems: [...new Set(problems)], lines }
}

async function openBrowser() {
  // IsolateSandboxedIframes: Chrome 159 tells a sandboxed frame half the size when a sharp phone is only simulated.
  const why: string[] = []
  for (const channel of ['chrome', 'msedge']) {
    try { return await chromium.launch({ channel, headless: true, env: childEnv(), args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-features=IsolateSandboxedIframes', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] }) } catch (e) { why.push(`${channel}: ${(e as Error).message.split('\n')[0]}`) }
  }
  throw new Error(`Chrome or Edge is needed to check templates. ${why.join(' ')}`)
}

async function main() {
  const began = Date.now()
  // The browser inherits this. Whoever works on this machine comes first.
  setPriority(constants.priority.PRIORITY_BELOW_NORMAL)
  mkdirSync(shots, { recursive: true })
  if (flag('look')) throw new Error('--look is called --light now. The look of a game is in its manifest.')
  const custom = value('dir'), base = path.join(root, 'games/templates')
  const named = args.filter((a, i) => !a.startsWith('--') && !['--dir', '--seconds', '--light', '--only'].includes(args[i - 1] ?? ''))
  const dirs = custom ? [path.resolve(custom)] : (existsSync(base) ? readdirSync(base, { withFileTypes: true }).filter((d) => d.isDirectory() && (!named.length || named.includes(d.name))).map((d) => path.join(base, d.name)) : [])
  if (!dirs.length) throw new Error('No template found in games/templates')
  let failed = false
  const entries = new Map<string, Entry>()
  await Promise.all(dirs.map(async (dir) => {
    const id = path.basename(dir), bad = (text: string) => { failed = true; console.error(`${id}: FAILED\n${text}`) }
    const m = readManifest(dir)
    if ('error' in m) return bad(m.error)
    // The guide is for the builder and never becomes part of a game. It is left out before the scan and not
    // after it, because one file that does not belong there ends the scan before the code is read.
    const bare = mkdtempSync(path.join(tmpdir(), 'ploot-scan-'))
    cpSync(dir, bare, { recursive: true, filter: (f) => !f.endsWith('.md') })
    const rules = await scanSource(bare).finally(() => rmSync(bare, { recursive: true, force: true }))
    if (rules.length) return bad(formatViolations(rules))
    const b = await bundle(dir)
    if ('errors' in b) return bad(formatViolations(b.errors))
    entries.set(id, { id, dir, manifest: m.manifest, code: b.code, test: b.test.code })
  }))
  // Only the engines these games run on.
  const looks = [...new Set([...entries.values()].map((e) => e.manifest.look))].filter((l) => !flag('no-build') || !existsSync(enginePath(l)) || !existsSync(testerPath(l)))
  for (const [b] of await Promise.all(looks.map((l: GameLook) => Promise.all([buildEngine(l), buildEngine(l, true)])))) console.log(`Engine built, ${b.look} look, ${Math.round(b.bytes / 1024)} KB`)
  const server = await serve(entries)
  const browser = await openBrowser()
  try {
    const devices = flag('desktop') ? [DESKTOP] : [DESKTOP, PHONE]
    const jobs = [...entries.values()].flatMap((e) => (flag('dials')
      ? e.manifest.dials.filter((d) => !value('only') || value('only')!.split(',').includes(d.key)).flatMap((d) => [d.min, d.max].map((v) => () => check(browser, server.origin, e, DESKTOP, { label: `${e.id}-${d.key}-${v}`, setup: { ...PLAIN, dials: { [d.key]: v } } })))
      : devices.map((d) => () => check(browser, server.origin, e, d))))
    // A few pages at a time, so the machine stays usable and the frame rates mean something.
    const results: Awaited<ReturnType<typeof check>>[] = []
    const next = async (): Promise<void> => { const job = jobs.shift(); if (!job) return; results.push(await job()); return next() }
    await Promise.all(Array.from({ length: [...entries.values()].some((e) => e.manifest.look === 'real') ? 1 : 2 }, next))
    for (const r of results) {
      if (r.problems.length) failed = true
      console.log(`${r.label} (${entries.get(r.label.replace(/-phone$/, ''))?.manifest.look ?? 'one dial'}): ${r.problems.length ? 'FAILED' : 'passed'} (${r.lines.join(', ')})`)
      for (const p of r.problems) console.log(`  ${p.replaceAll('\n', '\n  ')}`)
    }
    writeFileSync(path.join(shots, 'last-check.json'), JSON.stringify({ at: new Date().toISOString(), results }, null, 2))
  } finally { await browser.close(); server.close() }
  console.log(`${failed ? 'Some checks failed' : 'All checks passed'} in ${((Date.now() - began) / 1000).toFixed(0)} s. Pictures are in data/shots.`)
  // Importing the page shell leaves timers behind, so end here.
  process.exit(failed ? 1 : 0)
}
void main().catch((e) => { console.error((e as Error).message); process.exit(1) })
