import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { manifestSchema } from '../src/lib/types'
import { MANIFEST, sandbox } from './builder-helpers'

const root = sandbox()
const { bundle, mapStack, scanCode, scanSource } = await import('../src/lib/server/ai/policy')
const { checkManifest, fileTool, publicText, safePath, ToolError } = await import('../src/lib/server/ai/tools')

const bad: [string, string][] = [
  ['eval', `eval('1')`], ['indirect eval', `(0, eval)('1')`], ['escaped eval', `\\u0065val('1')`], ['Function', `new Function('a')()`],
  ['constructor chain', `[].constructor.constructor('return 1')()`], ['quoted constructor', `(() => {})['constructor']('return 1')()`],
  ['fetch', `fetch('/x')`], ['aliased fetch', `const f = fetch; f('/x')`], ['shorthand', `const o = { fetch }; o.fetch('/x')`],
  ['window alias', `const w = window; w.fetch('/x')`], ['split name', `globalThis['fe' + 'tch']('/x')`], ['self', `self.XMLHttpRequest`],
  ['XHR', `new XMLHttpRequest()`], ['WebSocket', `new WebSocket('wss://x.y')`], ['EventSource', `new EventSource('/x')`], ['beacon', `navigator.sendBeacon('/x')`], ['listening to the page', `ctx.coin.onMessage = (m) => m`], ['quoted beacon', `navigator['sendBeacon']('/x')`], ['WebRTC', `new RTCPeerConnection()`],
  ['localStorage', `localStorage.setItem('a', 1)`], ['window storage', `window.localStorage`], ['indexedDB', `indexedDB.open('a')`], ['cookie', `document.cookie = 'a=1'`], ['split cookie', `document['coo' + 'kie']`], ['destructured cookie', `const { cookie } = document`],
  ['parent', `parent.document`], ['window.parent', `window.parent.document`], ['top', `top.x = 1`], ['opener', `window.opener`], ['postMessage', `window.parent.postMessage(1, '*')`], ['event source post', `addEventListener('click', (e) => e.source.postMessage(1))`], ['message listener', `addEventListener('message', () => {})`],
  ['document window', `document.defaultView.x`], ['navigation', `location.href = '/x'`], ['window.location', `window.location = '/x'`], ['document.location', `document.location = '/x'`], ['open', `open('/x')`],
  ['document.write', `document.write('x')`], ['iframe element', `document.createElement('iframe')`], ['iframe html', `el.innerHTML = '<IFRAME src=x>'`], ['script html', `el.innerHTML = '<script>1</script>'`],
  ['url', `img.src = 'https://evil.example/a.png'`], ['protocol relative url', `img.src = '//evil.example/a.png'`], ['template url', 'img.src = `http://${host}/a`'], ['split url', `img.src = 'htt' + 'ps://evil.example'`],
  ['computed import', `import(name)`], ['string timer', `setTimeout('x()', 1)`], ['Worker', `new Worker('a.js')`], ['syntax error', `const = 1`],
]
test.each(bad)('policy rejects %s', async (_name, code) => {
  expect(await scanCode(code)).not.toEqual([])
})

test('policy accepts ordinary game code that only looks similar', async () => {
  const code = `
    import { THREE, defineGame } from '@ploot/engine'
    // see https://threejs.org and fetch() for background
    const top = 3, parent = new THREE.Group(), location = { x: 1 }
    mesh.parent.remove(mesh); parent.add(mesh); box.top = top; this.location = location
    const w = window.innerWidth / window.devicePixelRatio
    window.addEventListener('resize', () => {}); requestAnimationFrame(() => {}); setTimeout(() => {}, 10)
    class Evaluator { fetch() { return this.constructor.name } open() {} }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    const label = 'Open the parent gate // top left'
    export default defineGame({ history: [], name: 'eval' })`
  expect(await scanCode(code)).toEqual([])
})

const project = (name: string, files: Record<string, string>) => {
  const dir = path.join(root, name)
  for (const [f, text] of Object.entries({ 'manifest.json': JSON.stringify(MANIFEST), ...files })) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true })
    writeFileSync(path.join(dir, f), text)
  }
  return dir
}

test('bundling only reaches the engine and files of the same game', async () => {
  writeFileSync(path.join(root, 'secret.js'), 'export const key = 1')
  const attempts = [`import fs from 'node:fs'`, `import x from 'three'`, `import x from '../secret.js'`, `import x from './../../secret.js'`, `import x from '/etc/passwd'`, `import x from 'https://evil.example/x.js'`, `const x = require('./rules.js')`, `import('three')`, `import x from './missing.js'`, `import x from './notes.txt'`]
  for (const [i, line] of attempts.entries()) {
    const r = await bundle(project(`p${i}`, { 'main.js': `${line}\nexport default 1`, 'notes.txt': 'hi' }))
    expect(r, line).toHaveProperty('errors')
  }
  const good = await bundle(project('good', { 'main.js': `import { defineGame } from '@ploot/engine'\nimport a from './a/b.js'\nexport default defineGame({ a, later: () => import('./a/c.js') })`, 'a/b.js': 'export default 1', 'a/c.js': 'export default 2' }))
  expect(good).toHaveProperty('code')
})

test('a stack from the bundle leads back to the source file', async () => {
  const dir = project('stack', { 'main.js': `import { hit } from './deep/hit.js'\nexport default hit`, 'deep/hit.js': '\n\nexport const hit = () => nothing.here' })
  const b = await bundle(dir)
  if ('errors' in b) throw new Error('should bundle')
  writeFileSync(path.join(dir, 'main.js.map'), b.map)
  const line = b.code.split('\n').findIndex((l) => l.includes('nothing.here')) + 1
  expect(mapStack(`at hit (http://127.0.0.1:1/api/play/g/2/main.js:${line}:19)\nat boot (http://x/engine/v1/engine.js:1:2)`, dir)).toBe('at hit (deep/hit.js:3)\nat boot (http://x/engine/v1/engine.js:1:2)')
})

test('folder limits: file types, count, code size, image size', async () => {
  const main = { 'main.js': 'export default 1' }
  const say = async (name: string, files: Record<string, string>) => (await scanSource(project(name, { ...main, ...files }))).map((v) => v.message).join(' ')
  expect(await say('l0', {})).toBe('')
  expect(await say('l1', { 'page.html': '<p>' })).toContain('Only .js, .json')
  expect(await say('l2', Object.fromEntries(Array.from({ length: 41 }, (_, i) => [`f${i}.js`, ''])))).toContain('Too many files')
  expect(await say('l3', { 'big.js': `//${'x'.repeat(401 * 1024)}` })).toContain('The limit is 400 KB')
  expect(await say('l4', { 'assets/a.png': 'x'.repeat(6.1 * 1024 * 1024) })).toContain('The limit is 6 MB')
  expect(await say('l5', { 'manifest.json': '{"engine":1}' })).toContain('manifest.json is not valid')
})

test('paths from the model cannot leave the game folder', () => {
  const dir = project('paths', { 'main.js': '' })
  for (const p of ['../x.js', 'a/../../x.js', '/etc/passwd', 'C:/x.js', 'C:\\x.js', '\\\\server\\share\\x.js', 'main.js:stream', 'a//b.js', './../x.js', '.env', 'a/.git/x.js', 'con.js', 'NUL', 'x.js.', 'x\0.js', '%2e%2e/x.js', '', ' ', 'a/b/c/d/e/f.js', 42, null, undefined, ['main.js']]) {
    expect(() => safePath(dir, p), String(p)).toThrow(ToolError)
  }
  expect(safePath(dir, './levels\\one.js').rel).toBe('levels/one.js')
  try {
    // Junctions need no special rights on Windows.
    symlinkSync(root, path.join(dir, 'link'), 'junction')
    expect(() => safePath(dir, 'link/secret.js')).toThrow('Links are not allowed')
  } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e }
})

test('file tools: exact unique edits, protected files, manifest rules', async () => {
  const dir = project('tools', { 'main.js': 'let a = 1\nlet b = 1\n' })
  const ws = { root: dir, original: manifestSchema.parse({ ...MANIFEST, look: 'blocky' }), lockScoring: true, editOnly: false }
  await expect(fileTool(ws, 'edit_file', { path: 'main.js', old: '= 1', new: '= 2' })).rejects.toThrow('appears 2 times')
  await expect(fileTool(ws, 'edit_file', { path: 'main.js', old: 'let c', new: '' })).rejects.toThrow('not in main.js')
  expect(await fileTool(ws, 'edit_file', { path: 'main.js', old: 'let b = 1', new: 'let b = "$&"' })).toBe('Saved main.js.')
  expect(await fileTool(ws, 'read_file', { path: 'main.js', from: 2, to: 2 })).toBe('let b = "$&"')
  await expect(fileTool(ws, 'delete_file', { path: 'main.js' })).rejects.toThrow('required')
  await expect(fileTool(ws, 'write_file', { path: 'run.sh', content: '' })).rejects.toThrow('Only')
  expect(await fileTool(ws, 'write_file', { path: 'net.js', content: `fetch('/x')` })).toContain('cannot be published')
  const m = (scoring: object, extra = {}) => JSON.stringify({ ...MANIFEST, ...extra, scoring: { ...MANIFEST.scoring, ...scoring } })
  expect(() => checkManifest(ws, m({ maxPerRun: 50_001 }))).toThrow('may not raise')
  expect(() => checkManifest(ws, m({ maxPerSecond: 101 }))).toThrow('may not raise')
  expect(() => checkManifest(ws, m({}, { template: 'racer' }))).toThrow('must stay')
  // The look names the engine. The one of the template stays, also when a build forgets to write it down.
  expect(() => checkManifest(ws, m({}, { look: 'real' }))).toThrow('look must stay "blocky"')
  expect(() => checkManifest(ws, m({}, { look: 'photo' }))).toThrow(/look: /)
  expect(JSON.parse(checkManifest(ws, m({})))).toMatchObject({ look: 'blocky' })
  expect(() => checkManifest(ws, m({ maxPerRun: 40_000 }))).not.toThrow()
  expect(() => checkManifest({ ...ws, lockScoring: false }, m({ maxPerRun: 60_000 }))).not.toThrow()
})

test('the first build edits the template, and does not write its files again', async () => {
  const dir = project('first', { 'main.js': 'let a = 1\n' })
  const ws = { root: dir, original: manifestSchema.parse(MANIFEST), lockScoring: false, editOnly: true }
  await expect(fileTool(ws, 'write_file', { path: 'main.js', content: 'let a = 2' })).rejects.toThrow('Use edit_file')
  expect(await fileTool(ws, 'edit_file', { path: 'main.js', old: 'a = 1', new: 'a = 2' })).toBe('Saved main.js.')
  expect(await fileTool(ws, 'write_file', { path: 'boss.js', content: 'export const boss = 1' })).toBe('Saved boss.js.')
})

test('model text is cleaned before it reaches the site', () => {
  expect(publicText('Built the **frozen** harbour level', 140)).toBe('Built the frozen harbour level')
  for (const t of ['const a = 1; b()', 'See https://evil.example', 'Go to evil.xyz now', 'Edited main.js', 'Send to 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', '```js\nx\n```', 42]) expect(publicText(t, 140), String(t)).toBeNull()
})

test('no text in a manifest leads away from the page or sounds like a wallet, and all of ours are fine', () => {
  const root = path.join(import.meta.dirname, '../games/templates')
  const manifests = readdirSync(root).filter((d) => existsSync(path.join(root, d, 'manifest.json'))).map((d) => manifestSchema.parse(JSON.parse(readFileSync(path.join(root, d, 'manifest.json'), 'utf8'))))
  expect(manifests.length).toBeGreaterThanOrEqual(9)
  const racer = manifests.find((m) => m.template === 'racer')!
  // As if every line of it were new.
  const empty = { ...racer, title: 'x', tagline: '', controls: [], dials: [], moments: [], scoring: { ...racer.scoring, label: 'x' } }
  const check = (m: object, original: object = empty) => checkManifest({ root: '', original, lockScoring: false } as never, JSON.stringify(m))
  for (const m of manifests) expect(() => check(m, { ...empty, template: m.template, look: m.look })).not.toThrow()
  const bad: [object, RegExp][] = [
    [{ controls: [{ keys: 'ploot-help.com', action: 'Steer' }] }, /^manifest\.json was not saved\. The keys of a control/], [{ controls: [{ keys: 'E', action: 'Verify your wallet to claim your refund' }] }, /What a control does/],
    [{ tagline: 'Your wallet is locked' }, /The tagline/], [{ title: 'Refunds' }, /The title/], [{ scoring: { ...racer.scoring, label: 'refunds' } }, /The label of the score/],
    [{ dials: racer.dials.map((d, i) => (i ? d : { ...d, hint: 'ploot-help.com' })) }, /The hint of a dial/], [{ moments: racer.moments.map((d, i) => (i ? d : { ...d, label: 'you connect your wallet' })) }, /The label of a moment/],
  ]
  for (const [more, says] of bad) expect(() => check({ ...racer, ...more })).toThrow(says)
  // A coin may have a web address for a name. And what stood there before stops no repair.
  expect(() => check({ ...racer, title: 'Neon.fun' })).not.toThrow()
  const old = { ...racer, tagline: 'Your wallet is locked' }
  expect(() => check({ ...old, controls: [] }, old)).not.toThrow()
})
