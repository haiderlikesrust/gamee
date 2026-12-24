import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { SourceMap } from 'node:module'
import path from 'node:path'
import * as esbuild from 'esbuild'
import { manifestSchema, type Manifest } from '../../types'
import { withoutSecrets } from '../env'
import { sameCode } from './same-code'
import { withoutTester } from './tester'
import { plainCode, unwired } from './wiring'

// Static scan and bundling of generated game code.
//
// This is the SECOND layer. The real wall is the Content-Security-Policy and the
// sandboxed iframe the game runs in: no network, no storage, opaque origin. The
// scan exists to stop obvious abuse before it is published and to tell the
// builder, in words it can act on, which browser features are off limits. A
// determined author can hide from any static scan, so never relax the CSP
// because "the scan catches that".
//
// It uses esbuild's own parser instead of matching text: `define` rewrites only
// real references to a global (a local variable called "top" or a mesh.parent
// is fine), and `mangleProps` reports every property name, quoted or not.

export const LIMITS = { files: 40, sourceBytes: 400 * 1024, assetBytes: 6 * 1024 * 1024 } as const
export const SOURCE_EXT = ['.js', '.json']
export const ASSET_EXT = ['.webp', '.png', '.jpg', '.jpeg']
const ENGINE = '@ploot/engine'

/** Globals a game may not touch, with the reason shown to the builder. */
const NET = 'games have no network access'
const CODE = 'running code from text is not allowed'
const HOST = 'only the engine may talk to the page around the game'
const STORE = 'games have no storage of their own. ctx.save({ start, keep }) in setup keeps things for a player, see 17 in the engine reference'
const POPUP = 'browser dialogs and new windows are blocked. Draw it in the game HUD'
const WORKER = 'workers are blocked'
const GLOBALS: Record<string, string> = {
  eval: CODE, Function: CODE,
  fetch: NET, XMLHttpRequest: NET, WebSocket: NET, WebSocketStream: NET, EventSource: NET, WebTransport: NET,
  RTCPeerConnection: NET, webkitRTCPeerConnection: NET, RTCDataChannel: NET, Request: NET,
  localStorage: STORE, sessionStorage: STORE, indexedDB: STORE, caches: STORE, cookieStore: STORE,
  parent: HOST, top: HOST, opener: HOST, frames: HOST, postMessage: HOST, onmessage: HOST, BroadcastChannel: HOST, MessageChannel: HOST, frameElement: HOST,
  location: 'a game cannot navigate or read its address', history: 'a game cannot navigate',
  open: POPUP, alert: POPUP, confirm: POPUP, prompt: POPUP,
  Worker: WORKER, SharedWorker: WORKER, importScripts: WORKER, Worklet: WORKER,
}
/** window, self and globalThis are allowed only for these members. */
const WINDOW_OK = [
  'innerWidth', 'innerHeight', 'devicePixelRatio', 'addEventListener', 'removeEventListener', 'matchMedia', 'performance',
  'requestAnimationFrame', 'cancelAnimationFrame', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'AudioContext', 'webkitAudioContext', 'navigator',
]
const ROOTS = ['window', 'self', 'globalThis']
const DOCUMENT_BAD: Record<string, string> = {
  write: 'document.write is not allowed', writeln: 'document.write is not allowed', open: POPUP, location: GLOBALS.location!, domain: STORE,
}
/** Property names that are never needed in a game, on any object. */
const PROPS: Record<string, string> = {
  cookie: STORE, localStorage: STORE, sessionStorage: STORE, indexedDB: STORE, cookieStore: STORE,
  postMessage: HOST, contentWindow: HOST, contentDocument: HOST, defaultView: HOST, frameElement: HOST, opener: HOST,
  sendBeacon: NET, serviceWorker: WORKER, srcdoc: 'embedded pages are not allowed',
  onMessage: HOST,
}

const MARK = '__ploot_forbidden_'
const defines: Record<string, string> = {}
for (const g of Object.keys(GLOBALS)) defines[g] = MARK + g
for (const r of ROOTS) { defines[r] = MARK + r; for (const ok of WINDOW_OK) defines[`${r}.${ok}`] = ok }
for (const m of Object.keys(DOCUMENT_BAD)) defines[`document.${m}`] = `${MARK}document_${m}`

export interface Violation { file: string; line?: number; message: string }

function lineOf(source: string, word: string) {
  const i = source.search(new RegExp(`\\b${word}\\b`))
  return i < 0 ? undefined : source.slice(0, i).split('\n').length
}

/** Checks one piece of JavaScript. Returns every rule it breaks. */
export async function scanCode(code: string, file = 'main.js'): Promise<Violation[]> {
  const out: Violation[] = []
  const add = (message: string, word?: string) => { if (!out.some((v) => v.message === message)) out.push({ file, line: word ? lineOf(code, word) : undefined, message }) }
  const common = { format: 'esm', target: 'es2022', legalComments: 'none', treeShaking: false, logLevel: 'silent', charset: 'utf8' } as const

  let folded: string
  try {
    // First pass joins split strings such as 'coo' + 'kie' and drops comments.
    folded = (await withoutSecrets(() => esbuild.transform(code, { ...common, minifySyntax: true, sourcefile: file }))).code
  } catch (e) {
    return (e as esbuild.TransformFailure).errors?.map((x) => ({ file, line: x.location?.line, message: `Syntax error: ${x.text}` })) ?? [{ file, message: String(e) }]
  }

  // Dead code is removed by the first pass, so the original is checked as well.
  for (const text of [code, folded]) {
    const names = Object.keys(PROPS)
    const r = await withoutSecrets(() => esbuild.transform(text, {
      ...common, define: defines, mangleProps: new RegExp(`^(${names.join('|')})$`), mangleQuoted: true, mangleCache: {},
      logOverride: { 'unsupported-dynamic-import': 'warning', 'direct-eval': 'silent' },
    }))
    for (const [, name] of r.code.matchAll(new RegExp(`${MARK}(\\w+)`, 'g'))) {
      if (!name) continue
      if (ROOTS.includes(name)) add(`Do not use ${name} directly. Allowed: ${WINDOW_OK.map((x) => `${name}.${x}`).slice(0, 5).join(', ')} and timers.`, name)
      else if (name.startsWith('document_')) add(`document.${name.slice(9)}: ${DOCUMENT_BAD[name.slice(9)]}.`, name.slice(9))
      else add(`${name}: ${GLOBALS[name] ?? 'not allowed'}.`, name)
    }
    for (const name of Object.keys(r.mangleCache ?? {})) add(`.${name}: ${PROPS[name]}.`, name)
    if (r.warnings.some((w) => w.id === 'unsupported-dynamic-import')) add('import() only accepts a fixed path to a file of this game.', 'import')
  }

  const url = folded.replaceAll('http://www.w3.org/', '').match(/\b(?:https?|wss?|ftp):\/\/|["'`]\/\/[\w-]+\.|\bjavascript:/i)
  if (url) add(`Addresses outside the game are not allowed ("${url[0].replace(/["'`]/, '')}"). Use the engine's surfaces or generate_texture.`, 'http')
  if (/<\s*(iframe|script|object|embed|link|meta|base|form)\b|\biframe\b/i.test(folded)) add('Embedded pages, scripts and forms are not allowed.', 'iframe')
  if (/\bconstructor\s*(\?\.)?(\.|\[["'`])\s*constructor|\.constructor\s*(\?\.)?\(|\[["'`]constructor["'`]\]/.test(folded)) add(`Calling a constructor through .constructor: ${CODE}.`, 'constructor')
  if (/\bset(Timeout|Interval)\(\s*["'`]/.test(folded)) add(`Timers must be given a function: ${CODE}.`, 'setTimeout')
  if (/addEventListener\(\s*["'`]message/.test(folded)) add(`Listening for page messages: ${HOST}.`, 'message')
  return out
}

// ---- Folder checks ----------------------------------------------------------

export interface SourceFile { path: string; bytes: number }

/** Every file under dir, with forward slashes. Links are refused, not followed. */
export function listFiles(dir: string): SourceFile[] {
  const out: SourceFile[] = []
  const walk = (rel: string) => {
    for (const e of readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const p = rel ? `${rel}/${e.name}` : e.name
      if (e.isDirectory()) walk(p)
      else if (e.isFile()) out.push({ path: p, bytes: statSync(path.join(dir, p)).size })
      else throw new Error(`${p} is not a normal file`)
    }
  }
  walk('')
  return out.sort((a, b) => a.path.localeCompare(b.path))
}

const isAsset = (p: string) => ASSET_EXT.includes(path.posix.extname(p).toLowerCase())

/** How a manifest is written. A game that nobody can play together has no word about it, so its file, and the prompt that carries it, are as before. */
export const manifestText = ({ rooms, ...m }: Manifest) => JSON.stringify(rooms.length ? { ...m, rooms } : m, null, 2)

export function readManifest(dir: string): { manifest: Manifest } | { error: string } {
  let raw: unknown
  try { raw = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) } catch (e) { return { error: `manifest.json cannot be read: ${(e as Error).message}` } }
  const r = manifestSchema.safeParse(raw)
  return r.success ? { manifest: r.data } : { error: `manifest.json is not valid: ${r.error.issues.map((i) => `${i.path.join('.') || 'file'}: ${i.message}`).join('; ')}` }
}

/**
 * What a build may never change in the manifest, as a sentence for the model, or null.
 * template: the guide, the shop effects and the plan of the coin belong to it.
 * look: it names the engine the game runs on. The guides in the prompt, every special call in the game's
 * code (soldiers, block worlds) and all testing belong to that one engine. With another one the game would
 * lose those calls, or run as something nobody has ever looked at, and players would download a second
 * engine for it. A creator who wants another look starts from a base that has it.
 */
export function fixedInManifest(before: Pick<Manifest, 'template' | 'look'>, after: Pick<Manifest, 'template' | 'look'>): string | null {
  if (after.template !== before.template) return `template must stay "${before.template}".`
  if (after.look !== before.look) return `look must stay "${before.look}". It decides which engine the game runs on.`
  return null
}

/** The full policy check of a game folder. An empty list means it may be bundled. */
export async function scanSource(dir: string): Promise<Violation[]> {
  const out: Violation[] = []
  const files = listFiles(dir)
  if (files.length > LIMITS.files) out.push({ file: '.', message: `Too many files: ${files.length}. The limit is ${LIMITS.files}.` })
  let source = 0
  let assets = 0
  for (const f of files) {
    if (isAsset(f.path)) {
      assets += f.bytes
      if (!f.path.startsWith('assets/')) out.push({ file: f.path, message: 'Images must be inside assets/.' })
    } else {
      source += f.bytes
      if (!SOURCE_EXT.includes(path.posix.extname(f.path))) out.push({ file: f.path, message: `Only ${SOURCE_EXT.join(', ')} and images are allowed.` })
    }
  }
  if (source > LIMITS.sourceBytes) out.push({ file: '.', message: `The code is ${Math.round(source / 1024)} KB. The limit is ${LIMITS.sourceBytes / 1024} KB.` })
  if (assets > LIMITS.assetBytes) out.push({ file: 'assets', message: `Images add up to ${(assets / 1048576).toFixed(1)} MB. The limit is 6 MB.` })
  if (!files.some((f) => f.path === 'main.js')) out.push({ file: 'main.js', message: 'main.js is missing.' })
  const m = readManifest(dir)
  if ('error' in m) out.push({ file: 'manifest.json', message: m.error })
  if (out.length) return out
  const code = files.filter((f) => f.path.endsWith('.js')).map((f) => ({ path: f.path, text: readFileSync(path.join(dir, f.path), 'utf8') }))
  const { found, all } = await sameCode('scan', code.flatMap((f) => [f.path, f.text]), async () => {
    const found = (await Promise.all(code.map((f) => scanCode(f.text, f.path)))).flat()
    // Code that cannot be read at all is one of the things that were found.
    return { found, all: found.length ? '' : (await Promise.all(code.map((f) => plainCode(f.text)))).join('\n') }
  })
  out.push(...found)
  if (out.length || 'error' in m) return out
  return unwired(m.manifest, all).map((message) => ({ file: 'manifest.json', message }))
}

/** What a build is made of: main.js, which every browser can load, and test.js, which is the same with the test player in it. */
export interface Bundle { code: string; map: string; test: { code: string; map: string } }
const NO_BOT = 'ctx.bot is used here in code that players reach too, and their file has no test player. Use ctx.bot only inside bot(ctx) of defineGame, in functions that only bot() calls, or behind if (ctx.bot.active).'

/** Puts the four files of a build into its folder. versionFile() gives only main.js to players. */
export function writeBundle(dir: string, b: Bundle): void {
  for (const [name, x] of [['main', b], ['test', b.test]] as const) {
    writeFileSync(path.join(dir, `${name}.js`), x.code)
    writeFileSync(path.join(dir, `${name}.js.map`), x.map)
  }
}

/** Bundles main.js. The engine stays external, everything else must be the game's own file. */
export async function bundle(dir: string): Promise<Bundle | { errors: Violation[] }> {
  const files = listFiles(dir).filter((f) => SOURCE_EXT.includes(path.posix.extname(f.path).toLowerCase())).map((f) => ({ path: f.path, text: readFileSync(path.join(dir, f.path), 'utf8') }))
  // The name and the colours of a coin stand in the manifest, and hardly any game imports that file. The engine hands it over.
  const reads = files.some((f) => f.path.endsWith('.js') && f.text.includes('.json'))
  return sameCode('bundle', files.filter((f) => reads || f.path !== 'manifest.json').flatMap((f) => [f.path, f.text]), () => bundleNow(dir))
}

async function bundleNow(dir: string): Promise<Bundle | { errors: Violation[] }> {
  const root = path.resolve(dir)
  const errors: Violation[] = []
  const confine: esbuild.Plugin = {
    name: 'ploot-confine',
    setup(b) {
      b.onResolve({ filter: /.*/ }, (args) => {
        if (args.kind === 'entry-point') return undefined
        if (args.path === ENGINE && args.kind === 'import-statement') return { path: ENGINE, external: true }
        const from = path.relative(root, args.importer).replaceAll('\\', '/')
        const refuse = (text: string) => { errors.push({ file: from, message: text }); return { errors: [{ text }] } }
        if (args.kind !== 'import-statement' && args.kind !== 'dynamic-import') return refuse('Use import, not require.')
        if (!/^\.\.?\//.test(args.path)) return refuse(`Cannot import "${args.path}". Only ${ENGINE} and this game's own files are allowed.`)
        const target = path.resolve(args.resolveDir, args.path)
        if (!target.startsWith(root + path.sep)) return refuse(`"${args.path}" is outside the game.`)
        if (!SOURCE_EXT.includes(path.extname(target))) return refuse(`"${args.path}" must end in ${SOURCE_EXT.join(' or ')}.`)
        if (!statSync(target, { throwIfNoEntry: false })?.isFile()) return refuse(`"${args.path}" does not exist.`)
        return { path: target }
      })
    },
  }
  try {
    const r = await withoutSecrets(() => esbuild.build({
      entryPoints: [path.join(root, 'main.js')], absWorkingDir: root, bundle: true, write: false, format: 'esm', target: 'es2022',
      platform: 'browser', legalComments: 'none', logLevel: 'silent', charset: 'utf8', plugins: [confine], tsconfigRaw: '{}',
      // a ** b becomes Math.pow(a, b), which the engine makes the same in every browser.
      supported: { 'exponent-operator': false },
      // Names stay readable, and the map leads a crash report back to the source file.
      minify: false, sourcemap: 'external', sourcesContent: false, outfile: path.join(root, 'main.out.js'),
    }))
    const code = r.outputFiles.find((f) => f.path.endsWith('.js'))!.text
    const map = r.outputFiles.find((f) => f.path.endsWith('.map'))!.text
    // What gets published is the bundle, so the bundle is what must be clean.
    const found = await scanCode(code, 'main.js')
    if (found.length) return { errors: found }
    const players = await withoutTester(code, map)
    if (players.left.length) return { errors: players.left.map((l) => ({ ...l, message: NO_BOT })) }
    return { code: players.code, map: players.map, test: { code, map } }
  } catch (e) {
    if (errors.length) return { errors }
    const list = (e as esbuild.BuildFailure).errors
    if (!list) throw e
    return { errors: list.map((x) => ({ file: x.location?.file ?? 'main.js', line: x.location?.line, message: x.text })) }
  }
}

/** Rewrites "main.js:752:5" from a published bundle, or test.js in a playtest, into the source file and line the builder can open. */
export function mapStack(text: string, builtDir: string): string {
  const maps = new Map<string, SourceMap | null>()
  const mapOf = (name: string) => {
    const file = path.join(builtDir, `${name}.js.map`)
    if (!maps.has(name)) maps.set(name, existsSync(file) ? new SourceMap(JSON.parse(readFileSync(file, 'utf8'))) : null)
    return maps.get(name)
  }
  return text.replace(/(?:https?:\/\/[^\s()]*\/)?\b(main|test)\.js(?:\?[^\s():]*)?:(\d+):(\d+)/g, (whole, name: string, line: string, column: string) => {
    const at = mapOf(name)?.findEntry(Number(line) - 1, Number(column) - 1)
    return at && 'originalSource' in at && at.originalSource ? `${at.originalSource}:${at.originalLine + 1}` : whole
  })
}

export const formatViolations = (v: Violation[]) => v.map((x) => `${x.file}${x.line ? `:${x.line}` : ''} ${x.message}`).join('\n')
