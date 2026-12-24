import { spawn, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { constants, setPriority, tmpdir } from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { BRIDGE_VERSION, parseGameMessage, type GameRule, type HostToGame } from '../src/lib/bridge'
import { bundle, formatViolations, readManifest, writeBundle } from '../src/lib/server/ai/policy'
import { onStage, sleep } from '../src/lib/server/ai/stage'
import { templatesOnDisk } from '../src/lib/server/ai/templates'
import { copySource, hashSource, templateDir } from '../src/lib/server/ai/versions'
import { childEnv } from '../src/lib/server/env'
import { clipFiles } from '../src/lib/server/starters'
import { NO_COIN } from '../src/lib/signs'
import { TEMPLATES, type TemplateId, type Tier } from '../src/lib/types'

// Records a few seconds of real play of every base game, for the places that show one: silent, without menus, and
// made to loop. The game's own bot plays the real game in the real frame. Only the clock is ours: every picture is
// drawn in its own time, so a slow computer records the same smooth clip as a fast one.
//
//   npm run clips                       games without a clip, and those that changed since theirs was made
//   npm run clips -- --all              every game, for example after a change to the engine
//   npm run clips -- racer              only this one
//   npm run clips -- fps --skip 60      let the bot play a minute first, for games that get good later. This is remembered.
//   npm run clips -- racer --sheet      also write a sheet of pictures of the whole recording, and keep the recording
//   npm run clips -- racer --at 12.5    cut the kept recording at this second instead of where the most happens
//   npm run clips -- --check            only say which clips are out of date
//
// No two runs are the same, so a clip that was good is not made again without a reason.
// Needs Chrome and ffmpeg on the computer that runs it. The site needs neither: the clips are files in public/.

const FPS = 30
const WIDE = { width: 1280, height: 640 }, SMALL = { width: 640, height: 320 }
/** How long the bot plays, and how much of it becomes the clip, in seconds. */
const PLAY = 45, LENGTH = 6
/** The end fades into what comes just before the beginning, so the loop has no jump. */
const FADE = 0.5
/** The first seconds of a run are a countdown or a walk to the first enemy. */
const WARM_UP = 3
/** Together with the still below 1.2 MB. */
const LIMIT = { wide: 890_000, small: 240_000 }

const root = path.resolve(import.meta.dirname, '..')
const inPublic = (file: string) => path.join(root, 'public', file)
const noteFile = inPublic('/brand/clips/made.json')
/** What each clip was made from, how long the bot played before the recording, and where in the recording the clip starts. */
type Notes = Partial<Record<TemplateId, { of: string; skip: number; at: number }>>
const readNotes = (): Notes => (existsSync(noteFile) ? JSON.parse(readFileSync(noteFile, 'utf8')) as Notes : {})

// ---- A clock that waits for the picture ----------------------------------------

/** Runs in the game's frame. After hold() no time passes but what step() lets pass. */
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
    step(ms, n) { for (let i = 0; i < n; i++) { t += ms; for (const [k, x] of timers) if (x.at <= t) { timers.delete(k); x.f() } const all = [...frames.values()]; frames.clear(); for (const f of all) f(t) } },
  }
})()`

// ---- Recording -------------------------------------------------------------------

interface Recording { /** What was recorded, see Notes. */ of: string; skip: number; dir: string; count: number; /** What happened, with the number of the picture. */ moments: { at: number; key: string }[]; /** Pictures that belong to a run. */ runs: [from: number, to: number][] }
const picture = (dir: string, n: number) => path.join(dir, `${String(n).padStart(5, '0')}.jpg`)

/** Plays the game for a while and keeps every picture, but none of the first seconds when there is something to skip. */
async function record(kind: TemplateId, dir: string, of: string, skip: number): Promise<Recording> {
  const out = path.join(dir, 'game'), shots = path.join(dir, 'shots')
  copySource(templateDir(kind), out)
  mkdirSync(shots, { recursive: true })
  const built = readManifest(out), code = await bundle(out)
  if ('error' in built) throw new Error(built.error)
  if ('errors' in code) throw new Error(formatViolations(code.errors))
  writeBundle(out, code)
  const everyone: Tier = { id: 'everyone', name: 'Everyone', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
  // A rule without an effect for every moment: that way the game says when each one happens.
  const rules = built.manifest.moments.map((m): GameRule => ({ id: `m-${m.key}`.slice(0, 32), when: { on: 'moment', key: m.key, nth: 1 }, then: [], times: 100, report: true }))
  // Drawn larger than it is kept, which makes the edges smooth.
  return onStage(`clip-${kind}`, out, { viewport: WIDE, deviceScaleFactor: 1.5 }, undefined, async ({ context, url }) => {
    await context.addInitScript(CLOCK)
    const page = await context.newPage()
    const post = (m: HostToGame) => page.evaluate((x) => (window as unknown as { send(m: unknown): void }).send(x), m as unknown)
    const heard = async () => (JSON.parse(await page.evaluate(() => (window as unknown as { take(): string }).take())) as unknown[]).map(parseGameMessage)
    await page.goto(url('bot'), { waitUntil: 'commit' })
    for (let ready = false, end = Date.now() + 40_000; !ready; await sleep(60)) {
      if (Date.now() > end) throw new Error('The game did not start.')
      for (const m of await heard()) {
        if (m?.t === 'hello') await post({ t: 'setup', dials: {}, look: {}, minutes: 0, signs: NO_COIN })
        if (m?.t === 'ready') ready = true
      }
    }
    const frame = page.frames().find((f) => f !== page.mainFrame())!
    await frame.addStyleTag({ content: '.cg>:not(canvas){visibility:hidden!important}.cg>:not(canvas) *{visibility:hidden!important}' })
    await frame.evaluate(() => (window as unknown as { __clock: { hold(): void } }).__clock.hold())
    await post({ t: 'init', v: BRIDGE_VERSION, symbol: 'COIN', player: { balance: 0, tier: everyone, groups: [], badges: [], inventory: {} }, items: [], tiers: [everyone], muted: true, practice: true, spots: [], rules })
    const r: Recording = { of, skip, dir: shots, count: PLAY * FPS, moments: [], runs: [] }
    let from = 0, running = false
    for (let n = -Math.round(skip * FPS); n < r.count; n++) {
      // Two steps to a picture: the engine lowers its quality when it thinks that it runs below 60.
      await frame.evaluate((ms) => (window as unknown as { __clock: { step(ms: number, n: number): void } }).__clock.step(ms, 2), 500 / FPS)
      if (n >= 0) writeFileSync(picture(shots, n), await page.screenshot({ type: 'jpeg', quality: 96, scale: 'device', timeout: 15_000 }))
      for (const m of await heard()) {
        if (m?.t === 'runStart') { from = Math.max(0, n); running = true }
        else if (m?.t === 'runEnd' && running) { if (n > 0) r.runs.push([from, n]); running = false }
        else if (m?.t === 'rule' && n >= 0) r.moments.push({ at: n, key: m.ruleId.slice(2) })
        else if (m?.t === 'error') throw new Error(`The game crashed: ${m.message}`)
      }
    }
    if (running) r.runs.push([from, r.count])
    return r
  })
}

/** How much one picture differs from the one before, 0 to 255. A cut or a flash stands out. */
async function changes(r: Recording): Promise<number[]> {
  const out = [0]
  let last: Buffer | null = null
  for (let n = 0; n < r.count; n++) {
    const now = await sharp(picture(r.dir, n)).resize(64, 32, { fit: 'fill' }).removeAlpha().raw().toBuffer()
    if (last) { let d = 0; for (let i = 0; i < now.length; i++) d += Math.abs(now[i]! - last[i]!); out.push(d / now.length) }
    last = now
  }
  return out
}

/** The first picture of the best few seconds: rare things count most, and most of all when they happen at once. */
async function best(r: Recording): Promise<number> {
  const often = new Map<string, number>()
  for (const m of r.moments) often.set(m.key, (often.get(m.key) ?? 0) + 1)
  const change = await changes(r), usual = change.toSorted((a, b) => a - b)[Math.floor(change.length / 2)]!
  let top = { at: -1, worth: -Infinity }
  for (const [from, to] of r.runs) {
    for (let at = from + WARM_UP * FPS; at + (LENGTH + 0.5) * FPS <= to; at += 5) {
      const after = (n: number) => (n - at) / FPS
      let worth = 0
      for (const m of r.moments) {
        const s = after(m.at)
        // Just before it happens is the best place to start.
        if (s > 0.1 && s < LENGTH - FADE) worth += (s < 1.2 ? 2 : 1) / Math.sqrt(often.get(m.key)!)
      }
      const seen = change.slice(at, at + LENGTH * FPS)
      // A camera that jumps is a new start of the level, not a moment. And nobody wants to look at a bot that is stuck.
      worth -= seen.filter((c) => c > usual * 6 + 12).length * 1.5 + seen.filter((c) => c < usual * 0.2).length / FPS
      if (worth > top.worth) top = { at, worth }
    }
  }
  if (top.at < 0) throw new Error('No run was long enough for a clip.')
  return top.at
}

// ---- The files -------------------------------------------------------------------

/** ffmpeg on this computer. Nice to whoever is using it. */
function ffmpeg(...args: string[]): Promise<void> {
  return new Promise((done, failed) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-threads', '4', ...args], { env: childEnv() as NodeJS.ProcessEnv, stdio: ['ignore', 'inherit', 'pipe'], windowsHide: true })
    let said = ''
    p.stderr.on('data', (d: Buffer) => { said += d })
    p.once('error', failed)
    p.once('spawn', () => { try { setPriority(p.pid!, constants.priority.PRIORITY_BELOW_NORMAL) } catch { /* it only makes it slower for others */ } })
    p.once('exit', (code) => (code === 0 ? done() : failed(new Error(`ffmpeg: ${said.trim().slice(-600)}`))))
  })
}

/** Writes the pictures of the clip in order. The last ones fade into the ones just before the first. */
async function cut(r: Recording, at: number, to: string): Promise<void> {
  mkdirSync(to, { recursive: true })
  const length = Math.round(LENGTH * FPS), fade = Math.round(FADE * FPS)
  const raw = (n: number) => sharp(picture(r.dir, n)).resize(WIDE).removeAlpha().raw().toBuffer()
  for (let i = 0; i < length; i++) {
    const k = i - (length - fade)
    if (k < 0) { await sharp(picture(r.dir, at + i)).resize(WIDE).jpeg({ quality: 96, chromaSubsampling: '4:4:4' }).toFile(picture(to, i)); continue }
    const share = (k + 1) / (fade + 1), a = await raw(at + i), b = await raw(at - fade + k)
    for (let x = 0; x < a.length; x++) a[x] = a[x]! * (1 - share) + b[x]! * share
    await sharp(a, { raw: { ...WIDE, channels: 3 } }).jpeg({ quality: 96, chromaSubsampling: '4:4:4' }).toFile(picture(to, i))
  }
}

/** The best quality that fits. H.264 without sound, because every browser plays it by itself. */
async function encode(from: string, to: string, size: typeof WIDE, limit: number): Promise<void> {
  for (let crf = 23; crf <= 42; crf++) {
    await ffmpeg('-framerate', String(FPS), '-i', path.join(from, '%05d.jpg'), '-vf', `scale=${size.width}:${size.height}:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p`, '-an',
      '-c:v', 'libx264', '-preset', 'veryslow', '-tune', 'animation', '-profile:v', 'high', '-crf', String(crf), '-g', '300', '-movflags', '+faststart', '-color_range', 'tv', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', to)
    if (statSync(to).size <= limit) return console.log(`  ${path.basename(to)}: ${Math.round(statSync(to).size / 1024)} KB at crf ${crf}`)
  }
  throw new Error(`${path.basename(to)} does not get small enough.`)
}

/** Every second of the recording, for choosing by eye. */
async function sheet(r: Recording, to: string): Promise<void> {
  const w = 320, h = 160, across = 6, step = FPS, list = Array.from({ length: Math.ceil(r.count / step) }, (_, i) => i * step)
  const tiles = await Promise.all(list.map(async (n, i) => ({ left: (i % across) * w, top: Math.floor(i / across) * (h + 18), input: await sharp(picture(r.dir, n)).resize(w, h).toBuffer() })))
  const words = list.map((n, i) => `<text x="${(i % across) * w + 4}" y="${Math.floor(i / across) * (h + 18) + h + 14}" font-size="12" font-family="sans-serif" fill="#fff">${n / FPS} s ${[...new Set(r.moments.filter((m) => m.at >= n && m.at < n + step).map((m) => m.key))].join(' ').slice(0, 44)}</text>`)
  const height = Math.ceil(list.length / across) * (h + 18)
  await sharp({ create: { width: w * across, height, channels: 3, background: '#111' } }).composite([...tiles, { input: Buffer.from(`<svg width="${w * across}" height="${height}">${words.join('')}</svg>`), left: 0, top: 0 }]).jpeg({ quality: 82 }).toFile(to)
}

// ---- One game after the other --------------------------------------------------------

/** Where --sheet leaves a recording. It is a few hundred megabytes, and the next --sheet replaces it. */
const keptIn = (kind: TemplateId) => path.join(tmpdir(), `ploot-clip-${kind}`)

async function make(kind: TemplateId, o: { at?: number; skip?: number; sheet: boolean }): Promise<void> {
  const skip = o.skip ?? readNotes()[kind]?.skip ?? 0, kept = keptIn(kind), old = path.join(kept, 'recording.json')
  if (o.at !== undefined && !existsSync(old)) throw new Error(`Record it first: npm run clips -- ${kind} --sheet`)
  if (o.sheet) { rmSync(kept, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 }); mkdirSync(kept) }
  const dir = o.sheet ? kept : mkdtempSync(path.join(tmpdir(), `ploot-clip-${kind}-`))
  try {
    if (o.at === undefined) console.log(`${kind}: the bot plays ${skip + PLAY} seconds of ${TEMPLATES[kind].name}`)
    const r = o.at === undefined ? await record(kind, dir, hashSource(templateDir(kind)).slice(0, 16), skip) : JSON.parse(readFileSync(old, 'utf8')) as Recording
    if (o.sheet) { const to = path.join(kept, 'sheet.jpg'); await sheet(r, to); writeFileSync(old, JSON.stringify(r)); console.log(`  Sheet: ${to}`) }
    const at = o.at === undefined ? await best(r) : Math.round(o.at * FPS)
    if (at < FADE * FPS || at + LENGTH * FPS > r.count) throw new Error(`--at has to be between ${FADE} and ${PLAY - LENGTH}.`)
    const seen = r.moments.filter((m) => m.at >= at && m.at < at + LENGTH * FPS)
    console.log(`  Starts at ${(at / FPS).toFixed(1)} s: ${seen.map((m) => `${m.key} ${((m.at - at) / FPS).toFixed(1)}`).join(', ') || 'nothing special'}`)
    const pictures = path.join(dir, 'clip'), to = clipFiles(kind), done = (file: string) => path.join(dir, path.basename(file))
    await cut(r, at, pictures)
    await encode(pictures, done(to.wide), WIDE, LIMIT.wide)
    await encode(pictures, done(to.small), SMALL, LIMIT.small)
    await sharp(picture(pictures, 0)).webp({ quality: 80, effort: 6 }).toFile(done(to.still))
    mkdirSync(path.dirname(noteFile), { recursive: true })
    // Last, so a clip is replaced by a whole one or not at all.
    for (const file of Object.values(to) as string[]) copyFileSync(done(file), inPublic(file))
    writeFileSync(noteFile, `${JSON.stringify({ ...readNotes(), [kind]: { of: r.of, skip: r.skip, at: Number((at / FPS).toFixed(2)) } }, null, 2)}\n`)
  } finally {
    if (!o.sheet) rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 200 })
  }
}

async function main() {
  const args = process.argv.slice(2), has = (flag: string) => args.includes(flag)
  const ready = templatesOnDisk(), named = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--at' && args[i - 1] !== '--skip')
  const unknown = named.filter((n) => !ready.some((t) => t === n))
  if (unknown.length) throw new Error(`There is no game to record called ${unknown.join(', ')}. There are: ${ready.join(', ')}.`)
  const notes = readNotes()
  const old = (id: TemplateId) => notes[id]?.of !== hashSource(templateDir(id)).slice(0, 16) || !Object.values(clipFiles(id) as unknown as Record<string, string>).every((f) => existsSync(inPublic(f)))
  const list = ready.filter((id) => (named.length ? named.includes(id) : has('--all') || old(id)))
  if (has('--check')) return console.log(ready.map((id) => `${id}: ${old(id) ? 'needs a clip, or a new one' : 'up to date'}`).join('\n'))
  if (!list.length) return console.log('Every game has a clip, and none has changed since.')
  if (spawnSync('ffmpeg', ['-version'], { env: childEnv() as NodeJS.ProcessEnv, windowsHide: true }).error) throw new Error('ffmpeg was not found. Install it on this computer and open a new terminal.')
  const seconds = (flag: string) => {
    if (!has(flag)) return undefined
    const n = Number(args[args.indexOf(flag) + 1])
    if (!(n >= 0) || list.length !== 1) throw new Error(`Use ${flag} with one game and a number of seconds.`)
    return n
  }
  const at = seconds('--at'), skip = seconds('--skip')
  let failed = 0
  for (const kind of list) await make(kind, { at, skip, sheet: has('--sheet') }).catch((e: unknown) => { failed++; console.error(`${kind}: ${(e as Error).message}`) })
  if (failed) process.exitCode = 1
}

main().then(() => process.exit(), (e: unknown) => { console.error((e as Error).message); process.exit(1) })
