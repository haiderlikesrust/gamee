import { spawn } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { BRIDGE_VERSION, parseGameMessage, type HostToGame } from '../src/lib/bridge'
import { bundle, formatViolations, readManifest, writeBundle } from '../src/lib/server/ai/policy'
import { onStage, sleep } from '../src/lib/server/ai/stage'
import { copySource } from '../src/lib/server/ai/versions'
import { childEnv } from '../src/lib/server/env'
import { TEMPLATES, type TemplateId, type Tier } from '../src/lib/types'
import { SETS, type FilmSet, type View } from './stage-films-sets'

// Makes the footage of the stage on the create page: public/brand/stage. The game's own bot plays the real game, and a
// camera that stands still looks on. It stands still so that the coin can lie exactly on the billboard in the picture.
// Night, snow and rain are the ones of the game, chosen the way a creator chooses them.
//
//   npm run engine                                      once, for the engine with the test player
//   npx tsx scripts/stage-films.ts look racer 4,8,12    what the game's own camera sees at these seconds, for finding a place
//   npx tsx scripts/stage-films.ts try racer-day        one picture of a film, wide and upright
//   npx tsx scripts/stage-films.ts make racer-day ...   the films
//   npx tsx scripts/stage-films.ts cut racer-day ...    only cut and pack again what was recorded last
//
// Where the camera, the billboard and the moment are stands in stage-films-sets.ts. Needs Chrome and ffmpeg on this computer.
// STAGE_WORK is the folder for what lies in between, some gigabytes at most.

const FPS = 30, LENGTH = 7, FADE = 0.4
const WIDE = { width: 1920, height: 1080 }, SMALL = { width: 960, height: 540 }, TALL = { width: 720, height: 1280 }
const LIMIT = { wide: 2_400_000, small: 400_000, tall: 400_000 }
const root = path.resolve(import.meta.dirname, '..'), work = path.resolve(process.env.STAGE_WORK ?? path.join(tmpdir(), 'ploot-stage-films'))
const out = path.join(root, 'public/brand/stage')
const SHAPES = { wide: WIDE, tall: TALL }
type Shape = keyof typeof SHAPES

/** Runs in the frame of the game. After hold() no time passes but what step() lets pass, as in make-clips.ts. */
const CLOCK = `(() => {
  if (window.parent === window) return
  let held = false, t = 0, id = 1
  const raf = requestAnimationFrame.bind(window), now = performance.now.bind(performance), wait = setTimeout.bind(window), stop = clearTimeout.bind(window)
  const frames = new Map(), timers = new Map()
  performance.now = () => (held ? t : now())
  window.requestAnimationFrame = (f) => { const n = id++; frames.set(n, f); if (!held) raf((x) => { if (!held && frames.delete(n)) f(x) }); return n }
  window.cancelAnimationFrame = (n) => { frames.delete(n) }
  window.setTimeout = (f, ms = 0, ...a) => { if (!held) return wait(f, ms, ...a); const n = -id++; timers.set(n, { at: t + ms, f: () => f(...a) }); return n }
  window.clearTimeout = (n) => { if (!timers.delete(n)) stop(n) }
  window.__clock = {
    hold() { t = now(); held = true },
    step(ms, n) { for (let i = 0; i < n; i++) { window.__film.back(); t += ms; for (const [k, x] of timers) if (x.at <= t) { timers.delete(k); x.f() } const all = [...frames.values()]; frames.clear(); for (const f of all) f(t) } },
  }
  // The camera of the film. The game gets its own one back before it goes on, because a gun aims with it.
  const blank = new WeakSet()
  window.__film = {
    view: null, was: null, shop: null, board: null,
    back() { const { was, shop } = this; if (!was) return; const c = shop.ctx.camera; c.position.copy(was.p); c.quaternion.copy(was.q); c.fov = was.fov; c.updateProjectionMatrix(); this.was = null },
    frame(shop) {
      this.shop = shop; const { camera: c, sky, bot, player } = shop.ctx
      // Over the sights nothing else would be seen, and nobody gets hurt in a film.
      if (!bot.film) { const hold = bot.hold; bot.film = true; bot.hold = (k, on = true) => hold(k, k === 'aim' ? false : on) }
      if (player && typeof player.maxHealth === 'number') player.health = player.maxHealth
      shop.ctx.scene.traverse((o) => { if (!/^sign-/.test(o.name)) return; o.visible = o === this.board || !!o.parent && o.parent === this.board; o.traverse((m) => { const i = m.material?.map?.image; if (!i || blank.has(i)) return; blank.add(i); const g = i.getContext('2d'); g.fillStyle = m.material.isMeshBasicMaterial ? '#1d222b' : '#d8d3c8'; g.globalCompositeOperation = 'source-over'; g.fillRect(0, 0, i.width, i.height); m.material.map.needsUpdate = true }) })
      // Ten to thirty seconds after the start all flakes and drops of the engine fall at nearly the same height for a while, see uFall in sky.ts. Two minutes later they are spread out.
      shop.ctx.scene.traverse((o) => { const u = o.material?.uniforms; if (!u?.uFall || !u.uTime) return; const own = (u.uTime.own ??= u.uTime); if (u.uTime === own) u.uTime = { own, value: 0 }; u.uTime.value = u.uTime.own.value + 150 })
      // Coloured edges of the screen tell the player something, and a film has no player.
      const v = this.view; shop.ctx.renderer.post.tint?.setW?.(0); if (!v) return
      // A hit shakes the picture, and then the coin would slide off its billboard.
      shop.ctx.fx.shakeScale = 0
      if (v.keep && player) { const [a, b, d, e] = v.keep, q = player.position; q.x = Math.min(b, Math.max(a, q.x)); q.z = Math.min(e, Math.max(d, q.z)) }
      this.was = { p: c.position.clone(), q: c.quaternion.clone(), fov: c.fov }
      c.clearViewOffset(); c.up.set(0, 1, 0); c.position.set(...v.from); c.lookAt(...v.look); c.fov = v.fov; c.updateProjectionMatrix(); c.updateMatrixWorld()
      for (const o of c.children) if (v.hands === false) o.visible = false
      sky.frame(c)
    },
    see() { const s = this.shop.ctx, c = s.camera, d = c.position.clone(); c.getWorldDirection(d); const r = (v) => [v.x, v.y, v.z].map((n) => Math.round(n * 100) / 100); return JSON.stringify({ from: r(c.position), dir: r(d), fov: Math.round(c.fov), me: s.player ? r(s.player.position) : null }) },
    put(o) { this.board = o === 'own' ? this.shop.ctx.scene.getObjectByName('sign-board') : this.shop.board(o).object },
    corners() {
      if (!this.board) return null
      let m; this.board.traverse((o) => { m ??= o.material?.map ? o : undefined })
      const c = this.shop.ctx.camera, a = m.geometry.attributes.position; m.updateWorldMatrix(true, false)
      return [3, 2, 1, 0].map((i) => { const p = c.position.clone().set(a.getX(i), a.getY(i), a.getZ(i)).applyMatrix4(m.matrixWorld).project(c); return [(p.x + 1) / 2, (1 - p.y) / 2] })
    },
  }
})()`

/** The site around the game, with an engine that shows the film camera. */
function site(): string {
  const dir = path.join(work, 'site')
  mkdirSync(path.join(dir, 'public'), { recursive: true })
  for (const f of ['engine-test', 'public/engine', 'public/game-assets']) if (!existsSync(path.join(dir, f))) cpSync(path.join(root, f), path.join(dir, f), { recursive: true })
  for (const f of ['engine.js', 'engine-real.js', 'engine-blocky.js']) {
    const file = path.join(dir, 'engine-test/v1', f), code = readFileSync(file, 'utf8')
    if (code.includes('window.__film')) continue
    const from = 'frame(){if(this.blank||!this.made.size)return'
    if (code.split(from).length !== 2) throw new Error(`${f}: SignShop.frame looks different now.`)
    writeFileSync(file, code.replace(from, () => `frame(){window.__film&&window.__film.frame(this);if(this.blank||!this.made.size)return`))
  }
  return dir
}

type Hand = { page: import('playwright-core').Page; frame: import('playwright-core').Frame; step: (seconds: number) => Promise<void> }
async function open<T>(name: string, set: FilmSet, size: { width: number; height: number }, visit: (h: Hand) => Promise<T>): Promise<T> {
  const dir = path.join(work, 'games', name), kind = set.game
  copySource(path.join(root, 'games/templates', kind), dir)
  for (const [f, a, b] of set.edit ?? []) { const p = path.join(dir, f), s = readFileSync(p, 'utf8'); if (!s.includes(a)) throw new Error(`${f} has no ${a}`); writeFileSync(p, s.replace(a, b)) }
  const mf = path.join(dir, 'manifest.json'), own = JSON.parse(readFileSync(mf, 'utf8'))
  Object.assign(own.theme, set.theme, { time: set.own ?? set.time, weather: set.weather }); Object.assign(own.params, set.params); writeFileSync(mf, JSON.stringify(own))
  const built = readManifest(dir); if ('error' in built) throw new Error(built.error)
  const code = await bundle(dir); if ('errors' in code) throw new Error(formatViolations(code.errors))
  writeBundle(dir, code)
  const everyone: Tier = { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
  return onStage(`stage-${name}`, dir, { viewport: size, deviceScaleFactor: 1 }, undefined, async ({ context, url }) => {
    await context.addInitScript(CLOCK)
    const page = await context.newPage(), post = (m: HostToGame) => page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
    const heard = async () => (JSON.parse(await page.evaluate(() => (window as unknown as { take(): string }).take())) as unknown[]).map(parseGameMessage)
    await page.goto(url('bot'), { waitUntil: 'commit' })
    for (let ready = false, end = Date.now() + 60_000; !ready; await sleep(60)) {
      if (Date.now() > end) throw new Error('The game did not start.')
      for (const m of await heard()) {
        // The way a creator picks the light, see GameSetup.
        if (m?.t === 'hello') await post({ t: 'setup', dials: {}, look: { ...(!set.own && { time: set.time }), weather: set.weather }, minutes: 0, signs: { name: ' ', ticker: ' ', line: '', logo: null } as never })
        if (m?.t === 'ready') ready = true
      }
    }
    const frame = page.frames().find((f) => f !== page.mainFrame())!
    await frame.addStyleTag({ content: '.cg>:not(canvas){visibility:hidden!important}.cg>:not(canvas) *{visibility:hidden!important}' })
    await frame.evaluate('window.__clock.hold()')
    await post({ t: 'init', v: BRIDGE_VERSION, symbol: ' ', player: { balance: 0, tier: everyone, groups: [], badges: [], inventory: {} }, items: [], tiers: [everyone], muted: true, practice: true, spots: [], rules: [] })
    const step = async (seconds: number) => { for (let n = Math.round(seconds * FPS); n > 0; n -= 10) await frame.evaluate(`window.__clock.step(${500 / FPS}, ${Math.min(10, n) * 2})`); for (const m of await heard()) if (m?.t === 'error') throw new Error(`The game crashed: ${m.message}`) }
    return visit({ page, frame, step })
  })
}
const picture = (dir: string, n: number) => path.join(dir, `${String(n).padStart(5, '0')}.jpg`)
const setView = (h: Hand, v: View | null) => h.frame.evaluate(`window.__film.view = ${JSON.stringify(v)}`)

/** Small pictures side by side with a line below each. */
async function sheet(list: { at: string | Buffer; say: string }[], to: string, w = 480, h = 270, across = 3) {
  const tiles = await Promise.all(list.map(async ({ at }, i) => ({ left: (i % across) * w, top: Math.floor(i / across) * (h + 18), input: await sharp(at).resize(w, h, { fit: 'contain' }).toBuffer() })))
  const height = Math.ceil(list.length / across) * (h + 18), words = list.map(({ say }, i) => `<text x="${(i % across) * w + 4}" y="${Math.floor(i / across) * (h + 18) + h + 14}" font-size="11" font-family="sans-serif" fill="#fff">${say.replace(/[<&]/g, ' ')}</text>`)
  await sharp({ create: { width: w * across, height, channels: 3, background: '#111' } }).composite([...tiles, { input: Buffer.from(`<svg width="${w * across}" height="${height}">${words.join('')}</svg>`), left: 0, top: 0 }]).jpeg({ quality: 85 }).toFile(to)
}

async function look(kind: TemplateId, seconds: number[]) {
  const set = SETS[`${kind}-day`] ?? { game: kind, time: 'day', weather: 'clear' }
  await open(`look-${kind}`, set as FilmSet, { width: 960, height: 540 }, async (h) => {
    const list: { at: Buffer; say: string }[] = []; let t = 0
    for (const s of seconds) { await h.step(s - t); t = s; const say = await h.frame.evaluate('window.__film.see()') as string; console.log(kind, s, say); list.push({ at: await h.page.screenshot({ type: 'jpeg', quality: 90 }), say: `${s} ${say.replace(/["{}]/g, '')}` }) }
    await sheet(list, path.join(work, `look-${kind}.jpg`))
  })
}

async function record(name: string, set: FilmSet, only?: number) {
  // Each shape from the start of the game, so both show the same moment.
  for (const shape of ['wide', 'tall'] as const) {
    const size = SHAPES[shape], dir = path.join(work, 'shots', `${name}-${shape}`)
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true })
    await open(name, set, size, async (h) => {
      await h.step(set.after)
      // The game is a different one every time, so some films wait until the play is where the camera looks.
      for (let n = 0; set.when && n < 60 && !(await h.frame.evaluate(`(() => { const p = window.__film.shop.ctx.player?.position; return !!p && ${set.when} })()`)); n++) await h.step(0.5)
      if (set.board) await h.frame.evaluate(`window.__film.put(${JSON.stringify(set.board)})`)
      await setView(h, shape === 'tall' ? set.tall : set.view); await h.step(0.2)
      for (let n = 0; n < (only ?? Math.round((LENGTH + (set.spare ?? 1.5)) * FPS)); n++) {
        if (n) { if (only) await h.step(set.spread ?? 2.4); else await h.frame.evaluate(`window.__clock.step(${500 / FPS}, 2)`) }
        writeFileSync(picture(dir, n), await h.page.screenshot({ type: 'jpeg', quality: 95, timeout: 20_000 }))
      }
      const c = await h.frame.evaluate('window.__film.corners()') as number[][] | null
      if (only) console.log(name, shape, JSON.stringify(c?.map((p) => p.map((v) => Math.round(v * 1000) / 1000))), await h.frame.evaluate('window.__film.see()'))
      writeFileSync(path.join(dir, 'about.json'), JSON.stringify({ size, sign: c?.map((p) => p.map((v) => Math.round(v * 1e5) / 1e5)) ?? null }))
    })
  }
}

function ffmpeg(...args: string[]): Promise<void> {
  return new Promise((done, failed) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '6', ...args], { env: childEnv() as NodeJS.ProcessEnv, stdio: ['ignore', 'inherit', 'pipe'], windowsHide: true })
    let said = ''
    p.stderr.on('data', (d: Buffer) => { said += d }); p.once('error', failed)
    p.once('spawn', () => { try { setPriority(p.pid!, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* only nicer to others */ } })
    p.once('exit', (code) => (code === 0 ? done() : failed(new Error(`ffmpeg: ${said.trim().slice(-600)}`))))
  })
}

/** Where the film is cut: the end has to look like the beginning, because it fades into it. */
async function seam(dir: string, count: number, start = false): Promise<{ from: number; length: number }> {
  const small = await Promise.all(Array.from({ length: count }, (_, n) => sharp(picture(dir, n)).resize(96, 54, { fit: 'fill' }).removeAlpha().raw().toBuffer()))
  const far = (a: number, b: number) => { let d = 0; for (let i = 0; i < small[a]!.length; i++) d += (small[a]![i]! - small[b]![i]!) ** 2; return Math.sqrt(d / small[a]!.length) }
  const fade = Math.round(FADE * FPS); let best = { from: fade, length: Math.round(6 * FPS), gap: Infinity }
  for (let length = Math.round(6 * FPS); length <= Math.round(8 * FPS); length += 2) for (let from = fade; from + length <= count && !(start && from > fade); from += 2) { const gap = far(from - fade, from + length - fade) + far(from - 1, from + length - 1) + far(from - fade / 2, from + length - fade / 2); if (gap < best.gap) best = { from, length, gap } }
  console.log(`  seam at ${best.from}, ${(best.length / FPS).toFixed(1)} s, gap ${(best.gap / 3).toFixed(1)}`)
  return best
}

/** Written once in order, so every size has the same pictures. The last ones fade into those just before the first. */
async function pack(name: string) {
  mkdirSync(out, { recursive: true })
  for (const shape of ['wide', 'tall'] as const) {
    const dir = path.join(work, 'shots', `${name}-${shape}`), to = path.join(work, 'cut', `${name}-${shape}`), size = SHAPES[shape]
    let count = 0; while (existsSync(picture(dir, count))) count++
    const { from, length } = await seam(dir, count, SETS[name]?.start), fade = Math.round(FADE * FPS)
    rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true })
    const raw = (n: number) => sharp(picture(dir, n)).removeAlpha().raw().toBuffer()
    for (let i = 0; i < length; i++) {
      const k = i - (length - fade)
      if (k < 0) { copyFileSync(picture(dir, from + i), picture(to, i)); continue }
      const share = (k + 1) / (fade + 1), a = await raw(from + i), b = await raw(from - fade + k)
      for (let x = 0; x < a.length; x++) a[x] = a[x]! * (1 - share) + b[x]! * share
      await sharp(a, { raw: { ...size, channels: 3 } }).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toFile(picture(to, i))
    }
    const jobs = shape === 'wide' ? [[`${name}.mp4`, WIDE, LIMIT.wide], [`${name}-small.mp4`, SMALL, LIMIT.small]] as const : [[`${name}-tall.mp4`, TALL, LIMIT.tall]] as const
    for (const [file, s, limit] of jobs) {
      const at = path.join(out, file), log = path.join(work, 'cut', file)
      // Twice: the first time only looks where the bits are needed, so the film gets as large as it may be and no larger.
      const pass = (n: 1 | 2, rate: number) => ffmpeg('-framerate', String(FPS), '-i', path.join(to, '%05d.jpg'), '-vf', `scale=${s.width}:${s.height}:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p`, '-an',
        '-c:v', 'libx264', '-preset', s === WIDE ? 'medium' : 'slow', '-profile:v', 'high', '-b:v', String(Math.round(rate)), '-pass', String(n), '-passlogfile', log, '-g', '300', '-movflags', '+faststart', '-color_range', 'tv', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', ...(n === 1 ? ['-f', 'null', '-'] : [at]))
      let rate = (limit * 0.95 * 8) / (length / FPS)
      await pass(1, rate); await pass(2, rate)
      if (statSync(at).size > limit) { rate *= (limit / statSync(at).size) * 0.95; await pass(2, rate) }
      console.log(`  ${file} ${Math.round(statSync(at).size / 1024)} KB`)
    }
    await sharp(picture(to, 0)).webp({ quality: shape === 'wide' ? 82 : 78, effort: 6 }).toFile(path.join(out, shape === 'wide' ? `${name}.webp` : `${name}-tall.webp`))
    rmSync(to, { recursive: true, force: true })
  }
}

/** Writes src/lib/stage-shots.ts from the films that are there. */
function list() {
  const sign = (name: string, shape: Shape) => { const f = path.join(work, 'shots', `${name}-${shape}`, 'about.json'); return JSON.stringify(existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).sign : null).replaceAll(',', ', ') }
  const made = Object.entries(SETS).filter(([name]) => ['.mp4', '-small.mp4', '-tall.mp4', '.webp', '-tall.webp'].every((e) => existsSync(path.join(out, name + e))))
  const file = path.join(root, 'src/lib/stage-shots.ts'), old = readFileSync(file, 'utf8'), from = '// films\n', to = '  // end of films'
  if (!old.includes(from) || !old.includes(to)) throw new Error('stage-shots.ts has no place for the films.')
  writeFileSync(file, old.slice(0, old.indexOf(from) + from.length) + made.map(([name, s]) => `  { template: '${s.game}', time: '${s.time}', weather: '${s.weather}', ...files('${name}'), sign: ${sign(name, 'wide')}, tallSign: ${sign(name, 'tall')} },\n`).join('') + old.slice(old.indexOf(to)))
  console.log(made.length, 'films in stage-shots.ts')
}

async function main() {
  const [what, ...names] = process.argv.slice(2)
  mkdirSync(work, { recursive: true }); process.chdir(site())
  if (what === 'look') { const list = names.at(-1)!.split(',').map(Number); for (const k of names.slice(0, -1)) { if (!(k in TEMPLATES)) throw new Error(`No game ${k}`); await look(k as TemplateId, list).catch((e: unknown) => console.error(k, (e as Error).message)) } return }
  if (what === 'list') return list()
  for (const name of names) {
    const set = SETS[name], t0 = Date.now()
    if (!set) throw new Error(`No film ${name}. There are: ${Object.keys(SETS).join(', ')}`)
    try {
      if (what === 'try') {
        await record(name, set, 3)
        const list = (['wide', 'tall'] as const).flatMap((s) => [0, 1, 2].map((n) => ({ at: picture(path.join(work, 'shots', `${name}-${s}`), n), say: `${name} ${s} ${n}` })))
        await sheet(list, path.join(work, `try-${name}.jpg`), 640, 360)
      } else { if (what !== 'cut') await record(name, set); if (what !== 'record') await pack(name) }
      console.log(name, 'ok', Math.round((Date.now() - t0) / 1000), 's')
    } catch (e) { console.error(name, 'FAILED', (e as Error).message.slice(0, 500)); process.exitCode = 1 }
  }
}
main().then(() => process.exit(), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
