import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'

// A server where no browser opens: the site goes on, and the admin page says so.

const ROOT = mkdtempSync(path.join(tmpdir(), 'ploot-browser-'))
Object.assign(process.env, { DATA_DIR: path.join(ROOT, 'data'), CHAIN_MODE: 'demo', AI_MODE: 'demo', SITE_URL: 'http://localhost:3101', BROWSERS_AT_ONCE: '1' })

const chrome = { opens: true, open: 0, most: 0, args: [] as string[][], hangs: false, renderer: 'NVIDIA', canvas: 'enabled' }
const ended = vi.spyOn(process, 'kill').mockImplementation(() => true)
vi.mock('playwright-core', () => ({
  chromium: {
    launch: async (o: { channel?: string; args: string[] }) => {
      if (o.channel) throw new Error(`browserType.launch: Chromium distribution '${o.channel}' is not found`)
      if (!chrome.opens) throw new Error('browserType.launch: Target page, context or browser has been closed\nBrowser logs:\n\nChromium sandboxing failed!\n================================\nTo avoid the sandboxing issue, do either of the following:')
      chrome.most = Math.max(chrome.most, ++chrome.open)
      chrome.args.push(o.args)
      const plain = o.args.includes('--disable-gpu')
      const line = { send: async (what: string) => (what === 'SystemInfo.getInfo' ? { gpu: { auxAttributes: { glRenderer: chrome.renderer }, featureStatus: { '2d_canvas': plain ? 'unavailable_software' : chrome.canvas } } } : { processInfo: [{ type: 'browser', id: 91_001, cpuTime: 1 }, { type: 'GPU', id: 91_002, cpuTime: 1 }] }) }
      const context = { addInitScript: async () => {}, route: async () => {}, routeWebSocket: async () => {} }
      return { version: () => '161', on() {}, close: async () => { if (chrome.hangs) await new Promise(() => {}); chrome.open-- }, newContext: async () => context, newBrowserCDPSession: async () => line }
    },
  },
}))

vi.spyOn(process, 'cwd').mockReturnValue(ROOT)
const { browserReason, browserTrouble } = await import('../src/lib/server/ai/browser-state')
const { onStage, openBrowser, PlaytestUnavailable, requirePlaytest, sleep } = await import('../src/lib/server/ai/stage')
const { safetyView } = await import('../src/app/admin/safety-server')
const { db } = await import('../src/lib/server/db')
const alert = () => safetyView().alerts.find((a) => a.title === 'The worker cannot open a browser')

const { ENGINE_FILES } = await import('../src/lib/types')
for (const at of ['public/engine/v1', 'engine-test/v1']) { mkdirSync(path.join(ROOT, at), { recursive: true }); writeFileSync(path.join(ROOT, at, ENGINE_FILES.soft), '') }
const theme = { primary: '#112233', secondary: '#112233', accent: '#112233', sky: '#112233', ground: '#112233', fog: '#112233', time: 'day', weather: 'clear' }
writeFileSync(path.join(ROOT, 'manifest.json'), JSON.stringify({ engine: 1, template: 'racer', title: 'T', tagline: '', controls: [], scoring: { label: 'Points', maxPerSecond: 1000, maxPerRun: 1_000_000 }, theme, params: {} }))

beforeEach(() => { chrome.opens = true })
afterAll(() => { vi.restoreAllMocks(); db().close(); rmSync(ROOT, { recursive: true, force: true }) })

test('the admin page says why no browser opens, and stops saying it when one opens again', async () => {
  chrome.opens = false
  await expect(requirePlaytest()).rejects.toThrow(PlaytestUnavailable)
  const { at } = browserTrouble()!
  expect(alert()).toMatchObject({ bad: true, text: expect.stringContaining('Chromium: Chromium sandboxing failed!') })
  // Still the same trouble, so it is as old as it was.
  await sleep(5)
  await expect(requirePlaytest()).rejects.toThrow('No browser could be started')
  expect(browserTrouble()!.at).toBe(at)
  chrome.opens = true
  await requirePlaytest()
  expect(browserTrouble()).toBeNull()
  expect(alert()).toBeUndefined()
})

test('a browser that worked before and does not any more is noticed too', async () => {
  await (await openBrowser()).browser.close()
  chrome.opens = false
  await expect(openBrowser()).rejects.toThrow('No browser could be started')
  expect(alert()).toBeDefined()
})

test('the line that helps is picked out of what Playwright says', () => {
  expect(browserReason(new Error('launch: closed\n  - [pid=7][err] [1224/1:FATAL:zygote_host_impl_linux.cc:129] No usable sandbox! If you are'))).toMatch(/^\[1224.*No usable sandbox!/)
  expect(browserReason(new Error('launch: closed\n[pid=7][err] chrome: error while loading shared libraries: libnss3.so'))).toContain('libnss3.so')
  expect(browserReason('first\nsecond')).toBe('first')
  expect(browserReason('')).toBe('It did not start.')
})

test('one browser at a time when the settings say so', async () => {
  chrome.most = 0
  const visit = () => onStage('g', ROOT, {}, undefined, () => sleep(30))
  await Promise.all([visit(), visit(), visit()])
  expect([chrome.most, chrome.open]).toEqual([1, 0])
})

test('a browser that only believes to have a graphics card is started again without one, once, and then always like that', async () => {
  vi.resetModules()
  Object.assign(chrome, { renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)))', args: [], open: 0 })
  const fresh = await import('../src/lib/server/ai/stage')
  const seen = await fresh.onStage('g', ROOT, {}, undefined, async (s) => [s.software, s.url(), s.url('bot').replace(/^.*\//, ''), s.url('full').replace(/^.*\//, '')])
  expect(seen).toEqual([true, expect.stringMatching(/\/$/), '?bot=1', '?full=1'])
  await fresh.onStage('g', ROOT, {}, undefined, async () => {})
  expect(chrome.args.map((a) => a.includes('--disable-gpu'))).toEqual([false, true, true])
  expect(chrome.open).toBe(0)
  // With a card nothing is added.
  vi.resetModules()
  Object.assign(chrome, { renderer: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 5090 Direct3D11)', args: [] })
  expect(await (await import('../src/lib/server/ai/stage')).onStage('g', ROOT, {}, undefined, async (s) => s.software)).toBe(false)
  expect(chrome.args.map((a) => a.includes('--disable-gpu'))).toEqual([false])
})

test('a browser that hangs in a picture is ended by hand, or it would keep the processor for ever', async () => {
  chrome.hangs = true
  ended.mockClear()
  await onStage('g', ROOT, {}, undefined, async () => {})
  expect(ended.mock.calls).toEqual([[91_001, 'SIGKILL'], [91_002, 'SIGKILL']])
  chrome.hangs = false
}, 20_000)
