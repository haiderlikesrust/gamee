import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import { chromium, type Browser } from 'playwright-core'
import { gameHtml } from '../src/lib/server/play'
import { gameCsp } from '../src/lib/server/ai/shell'
import { ENGINE_FILES, LOOKS, manifestSchema, type GameLook } from '../src/lib/types'
import { adopt } from '../scripts/adopt-engine'
import { looksHere } from '../scripts/build-engine'

// One core, three looks. Which engine file a game gets, and what a player sees when it is not there.

const games = path.resolve(import.meta.dirname, '../games')
const sources = (dir: string): string[] => readdirSync(dir, { withFileTypes: true, recursive: true }).filter((e) => e.isFile() && e.name.endsWith('.ts')).map((e) => path.join(e.parentPath, e.name))

describe('source', () => {
  test('every layer is built on games/engine and nothing points to a staging copy', () => {
    const layers = readdirSync(games).filter((n) => n.startsWith('engine-'))
    expect(layers.length).toBe(looksHere().length - 1)
    for (const l of layers) for (const f of sources(path.join(games, l))) {
      const text = readFileSync(f, 'utf8')
      expect(text, f).not.toContain('engine-next')
      // Files may lie in folders of the layer. What leaves the layer goes to the core and nowhere else.
      for (const [, to] of text.matchAll(/from '(\.\.\/[^']+)'/g)) { const at = path.relative(path.join(games, l), path.resolve(path.dirname(f), to!)).replaceAll('\\', '/'); if (at.startsWith('..')) expect(at, f).toMatch(/^\.\.\/engine\//) }
    }
  })
  test('adopting a layer changes the staging name and nothing else', () => {
    const now = adopt(`import { clamp } from '../engine-next/math'\nexport * from "../engine-next/index"\n// games/engine-next/hud.ts, engine-nextish, public/engine-real`)
    expect(now).toBe(`import { clamp } from '../engine/math'\nexport * from "../engine/index"\n// games/engine/hud.ts, engine-nextish, public/engine-real`)
    expect(adopt(now)).toBe(now)
  })
  test('every finished game names a look that has an engine here', () => {
    for (const group of ['templates', 'drafts'].filter((g) => existsSync(path.join(games, g)))) for (const id of readdirSync(path.join(games, group))) {
      const m = manifestSchema.parse(JSON.parse(readFileSync(path.join(games, group, id, 'manifest.json'), 'utf8')))
      expect(looksHere(), id).toContain(m.look)
    }
  })
})

describe('the page of a game', () => {
  const O = 'http://ploot.test'
  let browser: Browser
  beforeAll(async () => { browser = await chromium.launch({ channel: 'chrome', headless: true }) })
  afterAll(() => browser?.close())
  /** Opens the page and answers with what it says, what it reports and which engines it asked for. */
  const open = async (look: GameLook | undefined, has: boolean, files: string[]) => {
    const page = await browser.newPage(), asked: string[] = []
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url())
      if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<script>window.got = []; addEventListener('message', (e) => got.push(e.data))</script><iframe sandbox="allow-scripts" src="/api/play/g/1/index.html"></iframe>` })
      if (url.pathname.endsWith('index.html')) return route.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': gameCsp(O, 'n') }, body: gameHtml(O, 'T', '#ffffff', 'n', look, has) })
      const file = url.pathname.replace('/engine/v1/', '')
      if (url.pathname.startsWith('/engine/')) asked.push(file)
      if (files.includes(file)) return route.fulfill({ contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: `export const boot = async () => { document.body.textContent = 'started ${file}' }` })
      return route.fulfill({ status: 404, body: 'Not found' })
    })
    await page.goto(O)
    const frame = page.frames()[1]!
    await frame.waitForFunction(() => document.body.textContent!.trim().length > 0 && /started|could not|needs/.test(document.body.innerText))
    const got = await page.evaluate(() => (window as unknown as { got: { phase: string; message: string }[] }).got), text = await frame.evaluate(() => document.body.innerText.trim())
    await page.close()
    return { text, asked, got }
  }
  test('an engine per look, soft for games without one', async () => {
    const all = Object.values(ENGINE_FILES)
    expect(new Set(all).size).toBe(LOOKS.length)
    for (const look of LOOKS) expect(await open(look, true, all)).toMatchObject({ text: `started ${ENGINE_FILES[look]}`, asked: [ENGINE_FILES[look]] })
    expect(await open(undefined, true, all)).toMatchObject({ text: 'started engine.js' })
  }, 60_000)
  test('a missing engine is said in words, to the player and to the page around it', async () => {
    const lost = await open('blocky', true, ['engine.js'])
    expect(lost.text).toBe('The game could not be loaded. Check your connection and reload the page.')
    expect(lost.got).toMatchObject([{ phase: 'load', message: expect.stringMatching(/^The game engine did not load\./) }])
    const never = await open('real', false, ['engine.js'])
    expect(never.text).toMatch(/not there yet \(engine-real\.js\)\. Your connection is fine/)
    expect(never.got).toMatchObject([{ phase: 'load', message: expect.stringMatching(/^The engine file engine-real\.js is missing on this site\./) }])
  }, 60_000)
})
