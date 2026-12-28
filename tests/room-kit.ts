import path from 'node:path'
import { readFileSync } from 'node:fs'
import * as esbuild from 'esbuild'
import type { Ctx, Game } from '../games/engine/types'
import { parseGameMessage, type GameToHost, type HostToGame } from '../src/lib/bridge'
import { oldWay, type MatchFormat } from '../src/lib/match'
import { CLOSED, looksOf, readDown, readFromProgram, roomItems, roomPlayer, waysOf, type Facts, type FromProgram, type RoomInfo, type RoomProof, type Together, type ToProgram } from '../src/lib/rooms'
import type { GamePlayer, Item, Manifest } from '../src/lib/types'
import { createBench, formatFacts } from '../rooms/kit/bench'
import { fakeTime, type FakeTime } from '../rooms/kit/time'
import { toLobby, type Link, type WireOptions } from '../rooms/kit/wire'
import { createPage, type Page } from './room-dom'

// Whole games with the real engine and the real rooms program in plain Node: no browser, no network, no waiting. Every
// player has his own copy of the engine, his own window and his own bad connection.
//
//   const t = await table('racer', { wire: { ping: 150, loss: 0.03 } })
//   const [ada, bob] = [await t.sit(), await t.sit()]
//   await t.run(60_000)
//   ada.ctx.room.seats[1].player.position
//
// The picture is not drawn, so what only shows (a shader, a layout, the frame rate) needs a real browser.

const project = path.resolve(import.meta.dirname, '..')

// ---- A game as code ------------------------------------------------------------------------

/** A template by name, or a small game written in a test: its main.js and its manifest. */
export type Source = string | { main: string; manifest: Record<string, unknown> }
export interface Built { code: string; manifest: Manifest; inputs: string[] }
/** Engine and game from another folder, for example an older state of both. */
export interface From { root?: string; /** Changes the manifest before the game sees it. */ manifest?(m: Record<string, unknown>): Record<string, unknown> }

/** three.js without a graphics card. What it draws goes nowhere, everything else is the real thing. */
const PRETEND = `
export * from 'three-itself'
const quiet = () => new Proxy(function () {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : k === 'then' ? undefined : quiet()), apply: () => quiet() })
const gl = { getExtension: () => null, getParameter: () => 'bench', RENDERER: 1, depthRange() {} }
export class WebGLRenderer {
  constructor(o) { this.domElement = o.canvas; this.ratio = 1; this.target = null }
  shadowMap = { enabled: false, type: 0, autoUpdate: true, needsUpdate: false }; info = { autoReset: true, reset() {}, memory: {}, render: { calls: 1, triangles: 1, frame: 0 } }; capabilities = { getMaxAnisotropy: () => 8, isWebGL2: true, maxTextureSize: 8192 }
  extensions = { get: () => null, has: () => false }; properties = { get: () => ({}) }; state = quiet(); autoClear = true; toneMapping = 0; toneMappingExposure = 1; xr = { enabled: false }; outputColorSpace = 'srgb'
  getContext() { return gl } setPixelRatio(r) { this.ratio = r } getPixelRatio() { return this.ratio } setSize() {} getSize(v) { return v.set(1280, 720) } getDrawingBufferSize(v) { return v.set(1280, 720) }
  setRenderTarget(t) { this.target = t } getRenderTarget() { return this.target } render(scene, camera) { this.info.render.frame++; if (scene.matrixWorldAutoUpdate) scene.updateMatrixWorld(); if (camera.parent === null) camera.updateMatrixWorld() } compile() {} compileAsync() { return Promise.resolve() }
  clear() {} clearDepth() {} clearColor() {} setClearColor() {} getClearColor(c) { return c } getClearAlpha() { return 1 } setClearAlpha() {} setViewport() {} getViewport(v) { return v } setScissor() {} setScissorTest() {} getScissorTest() { return false } initTexture() {} initRenderTarget() {} copyTextureToTexture() {} copyFramebufferToTexture() {} readRenderTargetPixels() {} dispose() {} resetState() {}
}
import { WebGLRenderTarget } from 'three-itself'
export class PMREMGenerator { fromScene() { return new WebGLRenderTarget(4, 4) } fromEquirectangular() { return new WebGLRenderTarget(4, 4) } fromCubemap() { return new WebGLRenderTarget(4, 4) } compileEquirectangularShader() {} compileCubemapShader() {} dispose() {} }
export class CubeCamera { constructor(n, f, t) { this.renderTarget = t; this.position = { set() {}, copy() {} } } update() {} }
`
const cache = new Map<string, Promise<Built>>()
export function build(game: Source, { root = project, manifest: change = (m) => m }: From = {}): Promise<Built> {
  const dir = typeof game === 'string' ? path.join(root, 'games/templates', game) : path.join(project, 'tests')
  const manifest = change(typeof game === 'string' ? JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')) : game.manifest) as unknown as Manifest
  // By what comes out: the same function with other numbers in it is another game.
  const key = JSON.stringify([game, root, manifest])
  let done = cache.get(key)
  if (!done) cache.set(key, (done = bundle()))
  return done
  async function bundle(): Promise<Built> {
    const engine = path.join(root, { soft: 'games/engine', real: 'games/engine-real', blocky: 'games/engine-blocky' }[manifest.look], 'index.ts'), three = path.join(project, 'node_modules/three')
    const out = await esbuild.build({
      stdin: { contents: `import { boot } from '@ploot/engine'; import game, * as all from './main.js'; let ctx; const g = Object.create(game); g.setup = (c) => { ctx = c; return game.setup(c) }; const going = boot(g); going.catch(() => {}); export const get = () => ctx; export const inside = all.inside_; export { game, going }`, resolveDir: dir, loader: 'js' },
      bundle: true, write: false, format: 'iife', globalName: 'made', target: 'es2024', platform: 'browser', legalComments: 'none', logLevel: 'silent', metafile: true, tsconfig: path.join(project, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"', TESTER: 'true' }, nodePaths: [path.join(project, 'node_modules')],
      plugins: [{ name: 'bench', setup(b) {
        b.onResolve({ filter: /^@ploot\/engine$/ }, () => ({ path: engine }))
        b.onResolve({ filter: /^three$/ }, () => ({ path: 'three', namespace: 'pretend' }))
        b.onResolve({ filter: /^three-itself$/ }, () => ({ path: path.join(three, 'build/three.module.js') }))
        b.onLoad({ filter: /.*/, namespace: 'pretend' }, () => ({ contents: PRETEND, loader: 'js', resolveDir: project }))
        b.onLoad({ filter: /[\\/]manifest\.json$/ }, () => ({ contents: JSON.stringify(manifest), loader: 'json' }))
        // What the cards keep to themselves: a test has to see that no hand of somebody else lies on a computer.
        if (game === 'cards') b.onLoad({ filter: /cards[\\/]main\.js$/ }, (a) => ({ contents: `${readFileSync(a.path, 'utf8')}\nexport const inside_ = { get night() { return night } }`, loader: 'js' }))
        // The boards of the gem table, to see whether what lies on a tray is what all others count.
        if (game === 'puzzle') b.onLoad({ filter: /puzzle[\\/]main\.js$/ }, (a) => ({ contents: `${readFileSync(a.path, 'utf8')}\nexport const inside_ = { get game() { return game } }`, loader: 'js' }))
        if (typeof game !== 'string') {
          b.onResolve({ filter: /^\.\/main\.js$/ }, () => ({ path: path.join(dir, 'main.js'), namespace: 'small' }))
          b.onResolve({ filter: /manifest\.json$/, namespace: 'small' }, () => ({ path: 'manifest.json', namespace: 'small' }))
          b.onLoad({ filter: /.*/, namespace: 'small' }, (a) => (a.path.endsWith('.json') ? { contents: JSON.stringify(manifest), loader: 'json' } : { contents: game.main, loader: 'js', resolveDir: dir }))
        }
      } }],
    })
    return { code: `${out.outputFiles[0]!.text}\nreturn made`, manifest, inputs: Object.keys(out.metafile.inputs) }
  }
}

interface Made { get(): Ctx | undefined; game: Game; going: Promise<void>; inside: unknown }
const NOBODY: GamePlayer = { balance: 0, tier: { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }, groups: [], badges: [], inventory: {} }

/** Lets everything go on that waits for a promise. */
export const breathe = () => new Promise<void>((r) => { setImmediate(r) })
export async function until(time: FakeTime, what: () => boolean, most = 20_000) { for (const end = time.now() + most; !what();) { if (time.now() >= end) return false; time.run(50); await breathe() } return true }
/** So many milliseconds of the pretend clock. */
export async function run(time: FakeTime, ms: number) { for (let left = ms; left > 0; left -= 100) { time.run(Math.min(100, left)); await breathe() } }

// ---- Alone -------------------------------------------------------------------------------------

export interface AloneOptions { seed?: number; time?: FakeTime; /** Plays by itself. */ bot?: boolean; fps?: number; setup?: Partial<Extract<HostToGame, { t: 'setup' }>>; items?: Item[]; player?: GamePlayer; /** Called after every picture. */ sees?(ctx: Ctx): void }
/** One person, one game, no room: what every game is without others. */
export async function alone(built: Built, { seed = 1, time = fakeTime(), bot = true, fps, setup = {}, items = [], player = NOBODY, sees }: AloneOptions = {}) {
  const said: GameToHost[] = [], errors: string[] = []
  const page: Page = createPage({ time, seed, search: bot ? '?bot=1' : '', ...(fps && { fps }), sees: () => { const ctx = made.get(); if (ctx && said.some((m) => m.t === 'ready')) sees?.(ctx) }, hears(raw) {
    const m = parseGameMessage(raw)
    if (!m) return
    said.push(m)
    if (m.t === 'error') errors.push(`${m.phase}: ${m.message}\n${m.stack ?? ''}`)
    if (m.t === 'hello') page.post({ t: 'setup', dials: {}, look: {}, minutes: 0, ...setup })
    if (m.t === 'ready') page.post({ t: 'init', v: 1, symbol: 'TEST', player, items, tiers: [], muted: true, practice: true, spots: [], rules: [] })
  } })
  const made = page.run<Made>(built.code)
  made.going.catch((e: Error) => { errors.push(`boot: ${e.stack}`) })
  if (!await until(time, () => said.some((m) => m.t === 'ready') || errors.length > 0, 30_000)) throw new Error('The game never got ready')
  if (!said.some((m) => m.t === 'ready')) throw new Error(errors.join('\n'))
  return { time, page, said, errors, get ctx() { return made.get()! }, game: made.game, run: (ms: number) => run(time, ms), started: () => said.some((m) => m.t === 'runStart'), play: () => page.post({ t: 'alone', why: 'nobody' }) }
}

/** A number made from everything that is in the world, the dice and the score. The same run gives the same number. */
export function trace(ctx: Ctx): string {
  let h = 0x811c9dc5, n = 0
  const add = (x: number) => { n++; h = Math.imul(h ^ (Math.round(x * 1000) | 0), 0x01000193) >>> 0 }
  ctx.scene.traverse((o) => { const e = o.matrixWorld.elements; add(e[12]!); add(e[13]!); add(e[14]!); add(e[0]!); add(o.visible ? 1 : 0) })
  for (const m of ctx.mobs.list) add(m.health)
  const { x, y, z } = ctx.player?.position ?? { x: 0, y: 0, z: 0 }
  add(x); add(y); add(z); add(ctx.run.score); add(ctx.run.lives); add(ctx.time.now); add(ctx.player?.health ?? 0)
  // The state of the dice, without taking a number out of them.
  add(((ctx.rng as unknown as { s?: number }).s ?? 0) % 1e6)
  return `${h.toString(16)}/${n}/${Math.round(ctx.run.score)}`
}

// ---- Together -----------------------------------------------------------------------------------------

export interface TableOptions extends From {
  /** Seconds nobody can be faster than, see Facts. */ least?: number
  seed?: number; wire?: WireOptions; /** Which of the game's ways, by "team", "race", "fight", "last" or "turns". Default: the first. */ kind?: string
  minutes?: number; dials?: Record<string, number>; most?: number; side?: number; bots?: boolean; met?: 'open' | 'link'
  /** Instead of one of its ways: formats of a creator. */ formats?: MatchFormat[]
}
export interface SitOptions { wire?: WireOptions; seed?: number; /** Its own bot plays. Default yes. */ bot?: boolean; fps?: number; pictures?: () => number; /** Called after every picture. */ sees?(ctx: Ctx): void; /** Milliseconds to load the game. */ loads?: number; items?: Item[]; player?: GamePlayer; room?: string | null; /** The format he picked, and with whom he came. */ wants?: string; party?: string; /** Do not wait until the game stands. */ quick?: boolean }

const blank = (n: number) => ({
  n, code: null as string | null, seat: -1, info: null as RoomInfo | null, load: null as Extract<FromProgram, { t: 'load' }> | null, page: null as Page | null, made: null as Made | null, ready: false,
  errors: [] as string[], said: [] as GameToHost[], heard: [] as FromProgram[], closed: [] as number[], overs: [] as { match: number; why: string }[], results: [] as { match: number; score: number; says: number[] | null }[], asks: [] as { what: string; match: string }[], proofs: [] as RoomProof[],
  /** Bytes and packets, and the most in one second. */
  up: { bytes: 0, packets: 0, most: 0 }, down: { bytes: 0, packets: 0, most: 0 },
})
interface More {
  readonly ctx: Ctx; readonly room: Ctx['room']; readonly connected: boolean; readonly host: boolean
  /** Leaves in good order. */
  leave(): void
  /** The tab is closed. */
  close(): void
  /** The cable is pulled and back after so long. */
  cut(back: number, notice?: number): void
  /** Loads the page again. */
  reload(): void
  hide(is: boolean): void; post(m: HostToGame): void; say(m: ToProgram): void; link(): Link | null; prove(): void
}
export type Chair = ReturnType<typeof blank> & More
export type Table = Awaited<ReturnType<typeof table>>
/** A room with the real program. Whoever sits down gets his own browser window. */
export async function table(game: Source, o: TableOptions = {}) {
  const { seed = 1, wire = { ping: 50 }, met = 'open' } = o, built = await build(game, o), { manifest } = built
  const bench = createBench({ seed, wire }), { time, lobby, site } = bench
  const mine = (manifest.rooms ?? []).find((r) => !o.kind || (r.way === 'team' ? 'team' : r.as ?? 'race') === o.kind), way = o.formats ? { ...oldWay(o.formats[0]!), line: '' } : mine && waysOf({ way: mine.way, ...(mine.way === 'versus' && { as: mine.as ?? 'race' }) } as Together, [mine], 'works').ways[0]
  if (!way) throw new Error('This game has no "rooms" in its manifest')
  const facts: Facts = { ...(o.least && { least: o.least }), ...(o.formats ? { ...formatFacts(o.formats, o.minutes), settings: { dials: o.dials ?? {}, look: {}, minutes: o.minutes ?? 0 } as Facts['settings'] } : { version: 1, settings: { dials: o.dials ?? {}, look: {}, minutes: o.minutes ?? 0 } as Facts['settings'], ways: [{ way: way.way, as: way.as, most: o.most ?? way.most, side: o.side ?? way.side, bots: o.bots ?? way.bots }] }) }
  const chairs: Chair[] = []
  let count = 0

  async function sit(s: SitOptions = {}): Promise<Chair> {
    const n = count++, person = `person-${site.word(16)}`, items = s.items ?? [], owner = s.player ?? NOBODY, looks = looksOf(owner, items), animal = n
    const me = blank(n)
    const flow = (f: typeof me.up) => { let from = time.now(), sum = 0; return (b: number) => { const t = time.now(); if (t - from >= 1000) { f.most = Math.max(f.most, sum); from = t; sum = 0 } sum += b; f.bytes += b; f.packets++ } }
    const goesUp = flow(me.up), comesDown = flow(me.down)
    let link: Link | null = null, gone = false, tries = 0, match = 0, reached = 0, hidden = false, slow = false
    const ticket = (room: string | null) => site.seal(site.ticket(facts, { p: person, animal, looks, met, way: facts.ways[0]!.way, room, game: 'pretend', wants: s.wants ?? null, party: s.party ?? null }))
    const say = (m: ToProgram) => { goesUp(JSON.stringify(m).length); link?.text(m) }
    const post = (m: HostToGame) => me.page?.post(m)

    /** The page makes one window for the room, and keeps it from match to match. */
    function open(m: Extract<FromProgram, { t: 'load' }>) {
      me.page?.close(); me.ready = false; me.load = m
      const w = m.facts.ways.find((x) => x.way === m.way)!
      const page = me.page = createPage({ time, seed: (s.seed ?? seed * 100) + n * 7 + 3, search: s.bot === false ? '' : '?bot=1', ...(s.fps && { fps: s.fps }), ...(s.pictures && { pictures: s.pictures }), sees: () => { const ctx = me.made?.get(); if (ctx && me.ready) s.sees?.(ctx) }, hears: (raw) => { if (me.page === page) hears(raw) } })
      time.after(s.loads ?? 700, () => { if (me.page === page) { me.made = page.run<Made>(built.code); me.made.going.catch((e: Error) => { me.errors.push(`boot: ${e.stack}`) }); if (hidden) page.hide(true) } })
      function hears(raw: unknown) {
        const g = parseGameMessage(raw)
        if (!g) { me.errors.push(`The page cannot read ${JSON.stringify(raw)?.slice(0, 200)}`); return }
        if (g.t !== 'net') me.said.push(g)
        if (g.t === 'hello') post({ t: 'setup', ...m.facts.settings, room: { ...(m.format ? startOf(m.facts.formats!.find((f) => f.id === m.format) as MatchFormat) : { way: w.way, as: w.as, most: w.most, side: w.side }), seat: me.seat } })
        else if (g.t === 'ready') { me.ready = true; post({ t: 'init', v: 1, symbol: 'TEST', player: roomPlayer(owner, items, w.way), items: roomItems(items, w.way), tiers: [], muted: true, practice: false, spots: [], rules: [] }); if (me.info) post({ t: 'room', room: me.info }); say({ t: 'ready', load: m.load }) }
        else if (g.t === 'error') me.errors.push(`${g.phase}: ${g.message}\n${g.stack ?? ''}`)
        else if (g.t === 'net') { goesUp(g.b.byteLength); link?.binary(new Uint8Array(g.b)) }
        else if (g.t === 'slow') { slow = g.slow; say({ t: 'fit', hidden, slow }) }
        else if (g.t === 'proof') me.proofs.push(g)
        else if (g.t === 'result') { me.results.push({ match: g.match, score: g.score, says: g.says }); say(g) }
        else if (g.t === 'start' || g.t === 'done' || g.t === 'over' || g.t === 'score' || g.t === 'deal') say(g)
        else if (g.t === 'leave') leave()
      }
    }
    function hear(raw: FromProgram) {
      const m = readFromProgram(JSON.stringify(raw))
      if (!m) throw new Error(`The page cannot read ${JSON.stringify(raw).slice(0, 200)}`)
      me.heard.push(m); comesDown(JSON.stringify(m).length)
      if (m.t === 'welcome') { me.seat = m.seat; me.code = m.code; tries = 0 }
      else if (m.t === 'load') { if (me.load && me.ready && JSON.stringify([me.load.facts, me.load.format]) === JSON.stringify([m.facts, m.format])) { me.load = m; say({ t: 'ready', load: m.load }) } else open(m) }
      else if (m.t === 'room') { me.info = m.room; if (me.ready) post({ t: 'room', room: m.room }) }
      else if (m.t === 'go') { match = m.match; reached = 0; post(m) }
      else if (m.t === 'need' || m.t === 'dealt') post(m)
      else if (m.t === 'over') { me.overs.push({ match: m.match, why: m.why }); post({ t: 'over', match: m.match, why: m.why, places: null }) }
      else if (m.t === 'ask') { me.asks.push(m); if (m.what === 'end') say({ t: 'ticket', ticket: ticket(me.code) }) }
    }
    function enter(room: string | null, back: boolean) {
      const mine: Link = link = toLobby(lobby, time, s.wire ?? wire, seed * 1000 + n * 31 + tries)({
        text: (m) => { if (link === mine) hear(m) },
        binary: (b) => { if (link !== mine) return; comesDown(b.length); const copy = new Uint8Array(b); reached = Math.max(reached, lastOf(copy)); if (me.ready) post({ t: 'net', b: copy.buffer }) },
        closed: (code) => { if (link !== mine) return; link = null; me.closed.push(code); if (!gone && (CLOSED[code as keyof typeof CLOSED]?.again ?? code === 1006) && tries < 5) time.after(500 * 2 ** tries++, () => { if (!link && !gone) enter(me.code, true) }) },
      })
      say({ t: 'enter', ticket: ticket(room), ...(back && { back: { match, seen: reached } }) })
      if (back && (hidden || slow)) say({ t: 'fit', hidden, slow })
    }
    const leave = () => { say({ t: 'leave' }); gone = true; me.page?.close() }
    const more: More = {
      get ctx(): Ctx { return me.made!.get()! },
      get room() { return me.made!.get()!.room }, get connected() { return link !== null },
      get host() { return me.info !== null && me.info.host === me.seat },
      leave,
      close() { gone = true; link?.close(); link = null; me.page?.close() },
      cut(back: number, notice?: number) { const old = link; link = null; old?.cut(notice); time.after(back, () => { if (!link && !gone) enter(me.code, true) }) },
      reload() { const old = link; link = null; old?.close(); me.page?.close(); me.page = null; me.load = null; me.ready = false; enter(me.code, false) },
      hide(is: boolean) { hidden = is; me.page?.hide(is); say({ t: 'fit', hidden, slow }) },
      post, say, link: () => link,
      prove() { post({ t: 'prove' }) },
    }
    // Not Object.assign: that would ask for the values once and keep them.
    const chair = Object.defineProperties(me, Object.getOwnPropertyDescriptors(more)) as Chair
    chairs.push(chair)
    enter(s.room ?? null, false)
    if (!s.quick && !await until(time, () => me.ready || me.errors.length > 0, 30_000)) throw new Error(`Player ${n} never got ready`)
    return chair
  }
  /** So many people come at the same moment, and the match begins on every screen. */
  async function match(n: number, s: SitOptions | ((i: number) => SitOptions) = {}) {
    const all: Chair[] = []
    for (let i = 0; i < n; i++) all.push(await sit({ ...(typeof s === 'function' ? s(i) : s), quick: true }))
    if (!await until(time, () => all.every((c) => c.ready && c.room.playing && c.room.clock() > 0), 60_000)) throw new Error(`The match never began: ${all.map((c) => `${c.ready} ${c.info?.phase} ${c.errors[0] ?? ''}`).join(' | ')}`)
    return all
  }
  /** Waits until all screens say the same about something, at most so long. Returns what they say in the end, one for each when they never agree. */
  async function agree<T>(what: (c: Chair) => T, of: readonly Chair[] = chairs, most = 2000): Promise<T | T[]> {
    let said: T[] = []
    if (await until(time, () => { said = of.map(what); return said.every((x) => JSON.stringify(x) === JSON.stringify(said[0])) }, most)) return said[0]!
    return said
  }
  return {
    built, facts, time, bench, chairs, sit, match, agree, run: (ms: number) => run(time, ms), until: (what: () => boolean, most?: number) => until(time, what, most),
    /** Everybody who sits here and has a match on his screen. */
    playing: () => chairs.every((c) => !c.made || c.room.playing),
    errors: () => chairs.flatMap((c) => c.errors.map((e) => `player ${c.n}: ${e}`)),
    close() { for (const c of chairs) c.close() },
  }
}
const startOf = (f: MatchFormat) => { const { way, as, most, side } = oldWay(f); return { way, as, most, side, format: f } }
/** Number of the newest event in a packet, as the page needs it to come back. */
function lastOf(b: Uint8Array): number { const d = readDown(b); let n = 0; for (const i of d?.items ?? []) if (i.k === 'event') n = Math.max(n, i.n); return n }
