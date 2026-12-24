import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { chromium, type Browser, type BrowserContextOptions, type Frame, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, test } from 'vitest'
import type { GameToHost, HostToGame } from '../src/lib/bridge'
import { CONNECTIONS, gameCsp, SANDBOX } from '../src/lib/server/ai/shell'
import { gameHtml } from '../src/lib/server/play'
import type { SpotInfo } from '../src/lib/types'

// The real engine in a real browser, in the same sandbox as on the site, with a page around it that
// this test plays. Needs public/engine/v1/engine.js: npm run engine.

const ENGINE = path.resolve('public/engine/v1/engine.js')
const O = 'https://ploot.test', GAME = `${O}/api/play/g/1/`
const spot = (id: string, place: SpotInfo['place'], title: string): SpotInfo => ({ id, place, title, line: place === 'menu' ? 'Packs cost USDC, not coins.' : '' })
const SPOTS = [spot('menu-stand', 'menu', 'Card corner'), spot('shop-stand', 'shop', 'Card shelf'), spot('stand', 'world', 'Card stand')]
const TIER = { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
const ITEM = { id: 'dmg', name: 'Hot rounds', description: 'More damage.', price: 500, kind: 'unlock' as const, effect: { key: 'damage', value: 1.25 } }

/** A walker who starts in front of the stand, and a door that also listens to E. */
const main = `
import { defineGame, humanoid } from '@ploot/engine'
const manifest = ${JSON.stringify({ title: 'Stand test', tagline: 'Walk up to the cards.', template: 'runner', engine: 1, controls: [{ action: 'Move', keys: 'WASD' }, { action: 'Open', keys: 'E' }], theme: { primary: '#48566a', secondary: '#d9cfc0', accent: '#ffb347', sky: '#9cc4e8', fog: '#cfe0ee', ground: '#8f9a7c', time: 'day', weather: 'clear', mood: 'calm' }, scoring: { label: 'Points', maxPerSecond: 10, maxPerRun: 1000 }, params: {} })}
let player
export default defineGame({
  manifest,
  setup(ctx) {
    ctx.world.ground({ size: 60 })
    ctx.spot('stand', { at: [9, 0, 9] })
    ctx.spot('stand', { at: [0, 0, 0] })
    ctx.spot('gone', { at: [0, 0, 1.5] })
  },
  startRun(ctx) {
    player = ctx.thirdPerson({ body: humanoid({ look: 'adventurer' }), at: [0, 0, 1.9], yaw: Math.PI, health: 100 })
    ctx.hud.prompt('E', 'Open the door')
  },
  update(dt, ctx) {
    if (ctx.input.pressed('interact')) ctx.run.add(1)
    window.at = player.position.z
  },
})`

/** A field seen from above, where nobody walks. The game counts the presses it gets. */
const field = main.slice(0, main.indexOf('let player')).replace('humanoid', 'THREE') + `
export default defineGame({
  manifest,
  setup(ctx) {
    ctx.world.ground({ size: 60 })
    ctx.spot('stand', { at: [3, 0, 0], scale: 1.6 })
    ctx.spot('far', { at: [60, 0, 0] })
    ctx.pointer.cursor = true
  },
  startRun(ctx) { ctx.camera.position.set(0, 9, 9); ctx.camera.lookAt(0, 0, 0) },
  update(dt, ctx) {
    if (ctx.pointer.tapped) ctx.run.add(1)
    const p = new THREE.Vector3(3, 1.8, 0).project(ctx.camera)
    window.at = { x: (p.x + 1) / 2, y: (1 - p.y) / 2 }
  },
})`

let browser: Browser, sharp: Browser | undefined
const start = (...more: string[]) => chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : []), ...more] })
beforeAll(async () => { expect(existsSync(ENGINE), 'Run "npm run engine" first').toBe(true); browser = await start() })
afterAll(async () => { await browser?.close(); await sharp?.close() })

async function open(spots: SpotInfo[], options: BrowserContextOptions = {}, code = main) {
  // Chrome 159 tells a sandboxed frame half the size when a sharp screen is only simulated. On a real one both are right.
  const context = await (options.deviceScaleFactor ? sharp ??= await start(`--force-device-scale-factor=${options.deviceScaleFactor}`) : browser).newContext({ viewport: { width: 1100, height: 640 }, ...options })
  // On Windows a mouse lock in a hidden browser grabs the real mouse of the person at the computer.
  await context.addInitScript("Element.prototype.requestPointerLock = () => { document.dispatchEvent(new Event('pointerlockerror')); return Promise.reject(new DOMException('Off in tests', 'NotSupportedError')) }")
  const page = await context.newPage()
  const problems: string[] = []
  page.on('pageerror', (e) => problems.push(e.message))
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url()), headers = { 'Access-Control-Allow-Origin': '*' }
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: `<meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0}iframe{border:0;width:100vw;height:100vh;display:block}</style><iframe sandbox="${SANDBOX}" src="${GAME}index.html"></iframe><script>said = []; const f = document.querySelector('iframe'); addEventListener('message', (e) => { if (e.source !== f.contentWindow) return; said.push({ ...e.data, real: navigator.userActivation.isActive }); if (e.data?.t === 'play') send({ t: 'seed', seed: 1 }) }); send = (m) => f.contentWindow.postMessage(m, '*')</script>` })
    if (url.href === `${GAME}index.html`) return route.fulfill({ contentType: 'text/html', headers: { 'Content-Security-Policy': gameCsp(O, 'n'), 'Connection-Allowlist': CONNECTIONS }, body: gameHtml(O, 'Stand test', '#cfe0ee', 'n') })
    if (url.href === `${GAME}main.js`) return route.fulfill({ contentType: 'text/javascript', headers, body: code })
    const file = path.resolve('public', `.${url.pathname}`)
    if (/^\/(engine|game-assets)\//.test(url.pathname) && existsSync(file)) return route.fulfill({ path: file, headers })
    return route.fulfill({ status: 404 })
  })
  await page.goto(O)
  type Said = GameToHost & { real: boolean }
  const said = (): Promise<Said[]> => page.evaluate(() => (globalThis as unknown as { said: Said[] }).said)
  const send = (m: HostToGame) => page.evaluate((x) => (globalThis as unknown as { send(m: unknown): void }).send(x), m)
  const asked = async () => (await said()).filter((m) => m.t === 'spot')
  const waitFor = async (what: string, ok: () => Promise<boolean>) => { for (let i = 0; i < 160; i++) { if (await ok()) return; if ((await said()).some((m) => m.t === 'error')) break; await page.waitForTimeout(50) } throw new Error(`Waited too long for ${what}. ${problems.join(' ')} ${JSON.stringify((await said()).slice(-3))}`) }
  await waitFor('ready', async () => (await said()).some((m) => m.t === 'ready'))
  const frame = page.frames().find((f) => f.url().startsWith(GAME))!
  await send({ t: 'init', v: 1, symbol: 'TEST', player: { balance: 900, tier: TIER, groups: [], badges: [], inventory: {} }, items: [ITEM], tiers: [TIER], muted: false, practice: false, spots, rules: [] })
  await waitFor('init', async () => (await frame.locator('.cg-pill').first().textContent())!.includes('TEST'))
  return { page, frame, problems, said, send, asked, waitFor, close: () => context.close() }
}
/** Menus fade in, so give them a moment. */
const picture = async (page: Page, name: string) => { await page.waitForTimeout(600); await page.screenshot({ path: `data/shots/spots-${name}.jpg`, type: 'jpeg', quality: 88 }) }
const buttons = (frame: Frame) => frame.locator('.cg-packs button').allTextContents()

describe('pack spots in the engine', () => {
  test('menu, shop and stand each ask the page, right after a real press', async () => {
    const g = await open(SPOTS)
    try {
      const { page, frame } = g
      // "gone" is not on, so nobody sees it.
      expect(await buttons(frame)).toEqual(['Card cornerPacks cost USDC, not coins.'])
      await picture(page, 'title')
      await frame.locator('.cg-packs button').click()
      await g.waitFor('the menu spot', async () => (await g.asked()).length === 1)
      expect((await g.asked())[0]).toMatchObject({ spotId: 'menu-stand', real: true })
      // The page closes its sheet. The keyboard is still on the button that opened it.
      await g.send({ t: 'pause' }); await g.send({ t: 'resume' })
      await page.waitForTimeout(100)
      expect(await frame.evaluate(() => (document.activeElement as HTMLElement).dataset.id)).toBe('menu-stand')

      await frame.locator('[data-a=shop]').click()
      expect(await frame.locator('.cg-item b').allTextContents()).toEqual(['Hot rounds', 'Card shelf', 'Card stand'])
      expect(await frame.locator('.cg-item').last().textContent()).toContain('Paid in USDC')
      await picture(page, 'shop')
      await frame.getByText('See the pack').first().click()
      await g.waitFor('the shop spot', async () => (await g.asked()).length === 2)

      await frame.locator('[data-a=close]').click()
      await frame.locator('[data-a=play]').click()
      const hint = frame.locator('.cg-prompt')
      await g.waitFor('the hint at the stand', async () => (await hint.textContent()) === 'ECard stand')
      await picture(page, 'stand')
      await page.keyboard.press('e')
      await g.waitFor('the stand', async () => (await g.asked()).length === 3)
      expect((await g.asked())[2]).toMatchObject({ spotId: 'stand', real: true })
      // The page opens its sheet, and the run waits.
      await g.send({ t: 'pause' })
      await frame.locator('[data-a=resume]').waitFor()
      expect(await buttons(frame)).toHaveLength(1)
      await g.send({ t: 'resume' })
      await g.waitFor('the menu to have the keyboard', () => frame.evaluate(() => (document.activeElement as HTMLElement).dataset.a === 'resume'))
      await frame.locator('[data-a=resume]').click()
      // The same press did not open the door behind it.
      expect(await frame.locator('.cg-pts .num').textContent()).toBe('0')

      // Away from the stand the game gets its own hint and its key back.
      await page.keyboard.down('s'); await page.waitForTimeout(900); await page.keyboard.up('s')
      await g.waitFor('the hint of the game', async () => (await hint.textContent()) === 'EOpen the door')
      await page.keyboard.press('e')
      await g.waitFor('the door', async () => (await frame.locator('.cg-pts .num').textContent()) !== '0')
      expect(await g.asked()).toHaveLength(3)
      expect(await frame.evaluate(() => document.querySelector<HTMLElement>('.cg')!.dataset.spots)).toBe('stand:ok gone:ok')
      expect(g.problems).toEqual([])
      expect((await g.said()).filter((m) => m.t === 'error')).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('switched off, the stand is neither seen nor felt, and comes back when the creator switches it on', async () => {
    const g = await open([])
    try {
      const { page, frame } = g
      expect(await buttons(frame)).toEqual([])
      await frame.locator('[data-a=play]').click()
      await page.waitForTimeout(500)
      await picture(page, 'off')
      expect(await frame.locator('.cg-prompt').textContent()).toBe('EOpen the door')
      await page.keyboard.press('e')
      // Straight through the place where the stand would be.
      await page.keyboard.down('w'); await page.waitForTimeout(1200); await page.keyboard.up('w')
      expect(await frame.evaluate(() => (globalThis as unknown as { at: number }).at)).toBeLessThan(-0.5)
      expect(await g.asked()).toEqual([])
      // Also while the menu is open already.
      await page.keyboard.press('Escape')
      await frame.locator('[data-a=resume]').waitFor()
      expect(await buttons(frame)).toEqual([])
      await g.send({ t: 'spots', spots: SPOTS })
      await frame.locator('.cg-packs button').waitFor({ timeout: 5000 })
      await g.send({ t: 'spots', spots: [] })
      await frame.locator('.cg-packs button').waitFor({ state: 'detached', timeout: 5000 })
      expect(await frame.locator('[data-a=resume]').count()).toBe(1)
    } finally { await g.close() }
  }, 60_000)

  test('where E already means something, the stand takes another key', async () => {
    const g = await open(SPOTS, {}, main.replace('startRun(ctx) {', "startRun(ctx) {\n    ctx.input.bind('parry', { keys: ['KeyE', 'KeyV'] })"))
    try {
      await g.frame.locator('[data-a=play]').click()
      await g.waitFor('the hint', async () => (await g.frame.locator('.cg-prompt').textContent()) === 'BCard stand')
      await g.page.keyboard.press('e'); await g.page.keyboard.press('v'); await g.page.waitForTimeout(300)
      expect(await g.asked()).toEqual([])
      await g.page.keyboard.press('b')
      await g.waitFor('the stand', async () => (await g.asked()).length === 1)
    } finally { await g.close() }
  }, 60_000)

  test('the hint follows the gamepad, and its small button opens the stand', async () => {
    const g = await open(SPOTS)
    try {
      const { page, frame } = g
      const pad = (down: number[]) => frame.evaluate((on) => { const p = { connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: on.includes(i), value: on.includes(i) ? 1 : 0 })) }; navigator.getGamepads = () => [p as unknown as Gamepad] }, down)
      await frame.locator('[data-a=play]').click()
      await g.waitFor('the hint', async () => (await frame.locator('.cg-prompt').textContent()) === 'ECard stand')
      await pad([1]); await g.waitFor('the hint for the pad', async () => (await frame.locator('.cg-prompt').textContent()) === 'ViewCard stand')
      await pad([]); await page.waitForTimeout(100)
      expect(await g.asked()).toEqual([])
      await pad([8]); await g.waitFor('the stand', async () => (await g.asked()).length === 1)
      await page.waitForTimeout(300)
      expect(await g.asked()).toHaveLength(1)
    } finally { await g.close() }
  }, 60_000)

  test('a game cannot open a pack, whatever it tries', async () => {
    const tries = `
    const t = window.n = (window.n ?? 0) + 1
    const attempt = (f) => { try { f() } catch (e) { window.no = [...(window.no ?? []), e.message] } }
    if (t === 60) attempt(() => ctx.coin.send({ t: 'spot', spotId: 'stand' }))
    if (t === 70) attempt(() => ctx.coin[['open', 'Spot'].join('')]('stand'))
    // The hands of the test player: they do nothing in the engine that players get.
    if (t === 80) attempt(() => { ctx.input.botPress('spot'); ctx.bot.press('interact') })
    if (t === 90) attempt(() => document.querySelector('.cg-prompt button')?.click())
    if (t === 100) attempt(() => dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', bubbles: true })))
    if (t === 110) { ctx.hud.show('title'); document.querySelector('[data-a=spot]').click(); ctx.hud.show(null) }
    if (t === 120) ctx.input.bind('spot', { keys: ['KeyW', 'KeyA', 'KeyD'] })
    window.seen = Object.getOwnPropertyNames(Object.getPrototypeOf(ctx.coin)).concat(Object.keys(ctx.coin)).filter((k) => /spot/i.test(k)).join()`
    const g = await open(SPOTS, {}, main.replace('update(dt, ctx) {', `update(dt, ctx) {${tries}`))
    try {
      const { page, frame } = g
      await frame.locator('[data-a=play]').click()
      await g.waitFor('the hint', async () => (await frame.locator('.cg-prompt').textContent()) === 'ECard stand')
      await g.waitFor('every try', () => frame.evaluate(() => (globalThis as unknown as { n: number }).n > 125))
      for (const k of ['a', 'd', 'a']) await page.keyboard.press(k)
      await page.waitForTimeout(200)
      expect(await g.asked()).toEqual([])
      expect(await frame.evaluate(() => (globalThis as unknown as { no: string[] }).no)).toEqual([expect.stringContaining('Only a player at a stand'), expect.stringContaining('is not a function')])
      expect(await frame.evaluate(() => (globalThis as unknown as { seen: string }).seen)).toBe('spotsIn,spots')
    } finally { await g.close() }
  }, 60_000)

  test('an offer waits until the fight is over, and hides again when one starts', async () => {
    const code = main.replace('  update(dt, ctx) {', `  calm: () => !window.fight,
  update(dt, ctx) {
      if (window.ask) { window.ask = false; window.got = ctx.offerPack('boss') }`)
    const g = await open([spot('boss', 'moment', 'Trophy pack')], {}, code)
    try {
      const { page, frame } = g, card = frame.locator('.cg-offer')
      const set = (o: { fight?: boolean; ask?: boolean }) => frame.evaluate((x) => { Object.assign(window, x) }, o)
      await frame.locator('[data-a=play]').click()
      await set({ fight: true, ask: true })
      await page.waitForTimeout(700)
      // It is on its way, but nobody is asked in the middle of a fight.
      expect([await frame.evaluate(() => (window as unknown as { got: boolean }).got), await card.isVisible()]).toEqual([true, false])
      await set({ fight: false }); await card.waitFor()
      await set({ fight: true }); await card.waitFor({ state: 'hidden' })
      await set({ fight: false }); await card.waitFor()
      await page.waitForTimeout(700)
      await card.locator('[data-a=no]').click()
      await page.waitForTimeout(300)
      expect(await card.isVisible()).toBe(false)
      expect(g.problems).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('an offer that waited for the end of the run leaves the heading of the end screen free', async () => {
    const code = main.replace('  update(dt, ctx) {', `  calm: () => false,
  update(dt, ctx) {
      if (window.ask) { window.ask = false; ctx.offerPack('boss') }
      if (window.end) { window.end = false; ctx.run.end({ title: 'Time limit', hold: 0, facts: { Precision: '26%', Headshots: 3, Streak: 'x5', Positions: 0 } }) }`)
    const g = await open([spot('boss', 'moment', 'Trophy pack')], {}, code)
    try {
      const { page, frame } = g, card = frame.locator('.cg-offer')
      await page.setViewportSize({ width: 1280, height: 720 })
      await frame.locator('[data-a=play]').click()
      await frame.evaluate(() => { Object.assign(window, { ask: true }) })
      await page.waitForTimeout(500)
      expect(await card.isVisible()).toBe(false)
      await frame.evaluate(() => { Object.assign(window, { end: true }) })
      await card.waitFor()
      await page.waitForTimeout(900)
      const box = async (s: string) => (await frame.locator(s).boundingBox())!
      const offer = await box('.cg-offer'), end = await box('.cg-screen .cg-card')
      expect(offer.y).toBeGreaterThanOrEqual(0)
      expect(offer.y + offer.height).toBeLessThanOrEqual(end.y)
      expect(g.problems).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('lives and a score item bought in the middle of a run work at once, the score item once a run', async () => {
    const code = main.replace('update(dt, ctx) {', `update(dt, ctx) {
      if (window.add) { ctx.run.add(window.add); window.add = 0 }
      window.lives = ctx.run.lives`)
    const items = [{ id: 'life', name: 'Second chance', description: '', price: 5, kind: 'consumable' as const, effect: { key: 'lives', value: 1 } }, { id: 'double', name: 'Double', description: '', price: 5, kind: 'consumable' as const, effect: { key: 'score', value: 1.5 } }]
    const g = await open([], {}, code)
    try {
      const { page, frame } = g, points = () => frame.locator('.cg-pts .num').textContent()
      const player = (inventory: Record<string, number>) => ({ balance: 900, tier: TIER, groups: [], badges: [], inventory })
      await g.send({ t: 'init', v: 1, symbol: 'TEST', player: player({}), items, tiers: [TIER], muted: false, practice: false, spots: [], rules: [] })
      await frame.locator('[data-a=play]').click()
      await frame.evaluate(() => { Object.assign(window, { add: 100 }) })
      await g.waitFor('the points', async () => (await points()) === '100')
      const lives = () => frame.evaluate(() => (window as unknown as { lives: number }).lives), before = await lives()
      await g.send({ t: 'player', player: player({ life: 1 }) })
      await g.waitFor('the life', async () => (await lives()) === before + 1)
      await g.send({ t: 'player', player: player({ double: 1 }) })
      await g.waitFor('the whole run to count more', async () => (await points()) === '150')
      await frame.evaluate(() => { Object.assign(window, { add: 100 }) })
      await g.waitFor('new points to count more', async () => (await points()) === '300')
      // The second one stays for the next run. The server would not count it twice either.
      await g.send({ t: 'player', player: player({ double: 1 }) })
      await page.waitForTimeout(400)
      expect(await points()).toBe('300')
      expect((await g.said()).filter((m) => m.t === 'use').map((m) => (m as unknown as { itemId: string }).itemId)).toEqual(['life', 'double'])
      expect(g.problems).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('an offer: only a real press opens the page, one a minute, five a run, and the game hears the card and nothing else', async () => {
    const real = [spot('boss', 'moment', 'Trophy pack')]
    const code = main.replace('let player', `let player, ahead = 0
      const now = performance.now.bind(performance)
      performance.now = () => now() + ahead
      window.later = () => { ahead += 61000 }`).replace('update(dt, ctx) {', `update(dt, ctx) {
      if (!window.set) { window.set = true; ctx.onPack((card) => { window.card = card }) }
      if (window.ask) { window.got = ctx.offerPack(window.ask); window.ask = '' }
      window.running = ctx.run.active`)
    const g = await open(real, {}, code)
    try {
      const { page, frame } = g
      const ask = async (id = 'boss') => {
        await frame.evaluate((x) => { const w = window as unknown as { ask: string; got?: boolean }; w.got = undefined; w.ask = x }, id)
        await frame.waitForFunction(() => (window as unknown as { got?: boolean }).got !== undefined)
        return frame.evaluate(() => (window as unknown as { got: boolean }).got)
      }
      const later = () => frame.evaluate(() => (window as unknown as { later(): void }).later())
      const card = frame.locator('.cg-offer')
      await frame.locator('[data-a=play]').click()
      await frame.waitForFunction(() => (window as unknown as { running?: boolean }).running)
      expect(await ask('attic')).toBe(false)
      expect(await ask()).toBe(true)
      expect(await card.textContent()).toMatch(/Trophy packOpen a pack of collectible cards\.Open a pack.Not now./)
      await page.waitForTimeout(800)
      await picture(page, 'offer')
      // Code can press the button, but nothing opens.
      await card.locator('[data-a=yes]').evaluate((b) => (b as HTMLElement).click())
      expect([await card.isVisible(), (await g.asked()).length]).toEqual([true, 0])
      await card.locator('[data-a=no]').click()
      expect([await card.isVisible(), (await g.asked()).length]).toEqual([false, 0])
      // The next one has to wait a minute.
      expect(await ask()).toBe(false)
      await later()
      expect(await ask()).toBe(true)
      await page.waitForTimeout(800)
      await card.locator('[data-a=yes]').click()
      await g.waitFor('the page', async () => (await g.asked()).length === 1)
      expect((await g.asked())[0]).toMatchObject({ spotId: 'boss', real: true })
      await g.send({ t: 'packOpened', card: { name: 'Moss Golem', rarity: 'Rare', valueUsd: 9000 } as unknown as { name: string; rarity: string } })
      await frame.waitForFunction(() => (window as unknown as { card?: object }).card)
      expect(await frame.evaluate(() => (window as unknown as { card: object }).card)).toEqual({ name: 'Moss Golem', rarity: 'Rare' })
      for (const more of [true, true, true, false]) {
        await later()
        expect(await ask()).toBe(more)
        await page.waitForTimeout(700)
        if (more) await card.locator('[data-a=no]').click()
      }
      // Packs were switched off while playing.
      await g.send({ t: 'spots', spots: [] })
      await later()
      expect(await ask()).toBe(false)
      expect(g.problems).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('says which stands nobody can use', async () => {
    const g = await open(SPOTS, {}, main.replace("ctx.spot('gone', { at: [0, 0, 1.5] })", "ctx.spot('high', { at: [6, 8, 0] }); ctx.spot('walled', { at: [-6, 0, 0] }); ctx.physics.add({ at: [-6, 0, 1.1], size: [3, 3, 0.3] })"))
    try {
      await g.frame.locator('[data-a=play]').click()
      await g.waitFor('the verdict', async () => (await g.frame.evaluate(() => document.querySelector<HTMLElement>('.cg')!.dataset.spots)) === 'stand:ok high:floating walled:blocked')
    } finally { await g.close() }
  }, 60_000)

  test('where nobody walks, a stand is pressed where it stands', async () => {
    const g = await open(SPOTS, {}, field)
    try {
      const { page, frame } = g
      await frame.locator('[data-a=play]').click()
      await g.waitFor('the verdict', async () => (await frame.evaluate(() => document.querySelector<HTMLElement>('.cg')!.dataset.spots)) === 'stand:ok far:out-of-view')
      const at = await frame.evaluate(() => (window as unknown as { at: { x: number; y: number } }).at), size = page.viewportSize()!, hint = frame.locator('.cg-prompt')
      // Beside it the game gets the press.
      await page.mouse.click(size.width * 0.2, size.height * 0.6)
      await g.waitFor('the press', async () => (await frame.locator('.cg-pts .num').textContent()) === '1')
      await page.mouse.move(at.x * size.width, at.y * size.height)
      await g.waitFor('the hint at the stand', async () => (await hint.textContent()) === 'ECard stand')
      await picture(page, 'field')
      // Code cannot press it. Such a press is only one for the game.
      await page.waitForTimeout(600)
      await frame.evaluate(({ x, y }) => { const f = document.querySelector('canvas')!; for (const t of ['pointerdown', 'pointerup']) f.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 9, pointerType: 'mouse', clientX: innerWidth * x, clientY: innerHeight * y })) }, at)
      await g.waitFor('the press by code', async () => (await frame.locator('.cg-pts .num').textContent()) === '2')
      expect(await g.asked()).toHaveLength(0)
      await page.mouse.click(at.x * size.width, at.y * size.height)
      await g.waitFor('the stand', async () => (await g.asked()).length === 1)
      expect((await g.asked())[0]).toMatchObject({ spotId: 'stand', real: true })
      expect(await frame.locator('.cg-pts .num').textContent()).toBe('2')
      await g.send({ t: 'pause' }); await g.send({ t: 'resume' })
      await frame.locator('[data-a=resume]').click()
      await page.mouse.move(at.x * size.width + 2, at.y * size.height)
      await g.waitFor('the hint again', async () => (await hint.textContent()) === 'ECard stand')
      await page.keyboard.press('e')
      await g.waitFor('the key', async () => (await g.asked()).length === 2)
      expect(g.problems).toEqual([])
    } finally { await g.close() }
  }, 60_000)

  test('a finger presses the stand too', async () => {
    const g = await open(SPOTS, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }, field.replace('at: [3, 0, 0]', 'at: [0, 0, 0]').replace('Vector3(3, 1.8, 0)', 'Vector3(0, 1.8, 0)'))
    try {
      const { page, frame } = g
      await frame.locator('[data-a=play]').tap()
      await page.waitForTimeout(900)
      const at = await frame.evaluate(() => (window as unknown as { at: { x: number; y: number } }).at)
      await page.touchscreen.tap(at.x * 390, at.y * 844)
      await g.waitFor('the stand', async () => (await g.asked()).length === 1)
      expect((await g.asked())[0]).toMatchObject({ spotId: 'stand', real: true })
      expect(await frame.locator('.cg-pts .num').textContent()).toBe('0')
    } finally { await g.close() }
  }, 60_000)

  test('on a phone the hint is a button', async () => {
    const g = await open(SPOTS, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 })
    try {
      const { page, frame } = g
      await picture(page, 'phone-title')
      await frame.locator('[data-a=play]').tap()
      const b = frame.locator('.cg-prompt button')
      await b.waitFor({ timeout: 8000 })
      await picture(page, 'phone-stand')
      await b.tap()
      await g.waitFor('the stand', async () => (await g.asked()).length === 1)
      expect((await g.asked())[0]).toMatchObject({ spotId: 'stand', real: true })
    } finally { await g.close() }
  }, 60_000)

  test('the speaker in the menu tells the page, once per press', async () => {
    const g = await open([])
    try {
      const mute = g.frame.locator('[data-a=mute]')
      await mute.click(); await mute.click()
      await g.waitFor('two messages', async () => (await g.said()).filter((m) => m.t === 'muted').length >= 2)
      expect((await g.said()).filter((m) => m.t === 'muted')).toMatchObject([{ muted: true }, { muted: false }])
    } finally { await g.close() }
  }, 60_000)
})
