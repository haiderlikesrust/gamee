import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Frame, Page } from 'playwright-core'
import sharp from 'sharp'
import { BRIDGE_VERSION, type GameSetup } from '../src/lib/bridge'
import { bundle, readManifest, writeBundle } from '../src/lib/server/ai/policy'
import { onStage, sleep, type Stage } from '../src/lib/server/ai/stage'
import { filmVisit } from '../src/lib/server/fair/film'
import { OP, pack, Pen, UNIT, unpack, unwrap, wrap } from '../src/lib/tape-form'
import { ENGINE_FILES, TESTER_ENGINE, type Manifest } from '../src/lib/types'
import { compareLook, describe, differences, onlyShifted, pixels, soundsOff, type Look, type Played } from './parts-compare'

// Proves that a template still plays exactly as before, for example after it was split into parts. Real runs are written down
// once, and later the files as they are then play the same tapes. No wallet, no database, no network, one hidden browser.
//   npx tsx scripts/parts-runs.ts record fps motorsport    plays and writes down
//   npx tsx scripts/parts-runs.ts check fps                plays the tapes again and says what differs first
//   npx tsx scripts/parts-runs.ts look fps                 six pictures. The first set is "before", every later one is compared with it
// Words behind the names: from=folder (a template that lies somewhere else), only=text (runs with this in their name),
// runs=folder (where the tapes lie, or PARTS_RUNS), new=1 (look: writes a new set "before").
// It ends with 1 when something differs.
//
// Two kinds of runs. In most of them the test player of the template plays, on a tape that only gives time and chance. He is part
// of the files, so he has to decide the same as well. In "keys" somebody pressed real keys once, and they are on the tape.

const root = path.resolve(import.meta.dirname, '..'), args = process.argv.slice(2), [what = '', ...rest] = args.filter((a) => !a.includes('='))
const o = Object.fromEntries(args.filter((a) => a.includes('=')).map((a) => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)])) as Record<string, string | undefined>
const store = path.resolve(o.runs ?? process.env.PARTS_RUNS ?? path.join(root, 'data/parts-runs'))
const VIEW = { width: 1280, height: 720 }, tier = { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }
const INIT = { t: 'init', v: BRIDGE_VERSION, symbol: 'TEST', player: { balance: 0, tier, groups: [], badges: [], inventory: {} }, items: [], tiers: [tier], muted: true, practice: false, spots: [], rules: [] } as const

// ---- Which runs ------------------------------------------------------------------

interface Plan { name: string; seed: number; seconds: number; dials?: Record<string, number>; /** Pictures a second. */ fps?: number; save?: string; /** Somebody presses keys instead of the test player. */ keys?: boolean; /** Seconds at which "look" takes a picture. */ look?: number[] }
const PLANS: Record<string, Plan[]> = {
  fps: [
    { name: 'missions', seed: 1011, seconds: 120, look: [4, 20, 45] },
    { name: 'missions-hard', seed: 2022, seconds: 90, dials: { enemySkill: 0.62, enemyDamage: 1.4, enemyCount: 1.5, enemyPace: 1.6, spareLives: 1 }, fps: 144 },
    // Hardly to be beaten, so he comes through the street, the yard, the house, the counter attack and the gunner.
    { name: 'missions-far', seed: 3033, seconds: 420, dials: { playerHealth: 300, spareLives: 5, gunPower: 3, holdSeconds: 20, enemySkill: 0.1, enemyDamage: 0.2 } },
    { name: 'last-one', seed: 4044, seconds: 120, dials: { aloneMatch: 1, playerHealth: 300, gunPower: 1.5, rivalSkill: 0.15 }, look: [4, 15, 25] },
    { name: 'most-points', seed: 5055, seconds: 120, dials: { aloneMatch: 2, rivalSkill: 0.6 }, fps: 40 },
    { name: 'keys', seed: 6066, seconds: 60, keys: true },
  ],
  motorsport: [
    { name: 'race', seed: 1011, seconds: 200, dials: { laps: 1 }, look: [6, 30, 90] },
    { name: 'race-hard', seed: 2022, seconds: 200, dials: { laps: 1, rivals: 4 }, save: JSON.stringify({ start: {}, keep: { chosen: 2, races: 3, bonnet: true, help: true } }), fps: 144, look: [12, 60, 110] },
    { name: 'race-easy', seed: 3033, seconds: 200, dials: { laps: 1, level: 0 }, fps: 40 },
    { name: 'clock', seed: 4044, seconds: 200, dials: { laps: 1, rivals: 0 } },
    { name: 'two-laps', seed: 5055, seconds: 360, dials: { laps: 2, level: 2 } },
    { name: 'keys', seed: 6066, seconds: 75, dials: { laps: 1 }, keys: true },
  ],
}
/** For a template without a plan of its own: the usual numbers, the lowest, the highest, and somebody with keys. */
const plansOf = (m: Manifest): Plan[] => PLANS[m.template] ?? (() => {
  const at = (k: 'min' | 'max') => Object.fromEntries(m.dials.map((d) => [d.key, d[k]]))
  return [
    { name: 'usual', seed: 1011, seconds: 100, look: [4, 20, 45] }, { name: 'usual-other', seed: 2022, seconds: 100, fps: 144 }, { name: 'usual-slow', seed: 3033, seconds: 100, fps: 40 },
    { name: 'lowest', seed: 4044, seconds: 80, dials: at('min'), look: [4, 15, 30] }, { name: 'highest', seed: 5055, seconds: 80, dials: at('max') }, { name: 'keys', seed: 6066, seconds: 45, keys: true },
  ]
})()
const setupOf = (p: Plan): GameSetup => ({ dials: p.dials ?? {}, look: {}, minutes: p.keys ? p.seconds / 60 : 0 })

/** A tape for the test player: who plays, the seed, then only time. The pictures come a bit unevenly, as they do for people. */
function timeOnly(p: Plan, seconds: number): Uint8Array {
  const pen = new Pen(), host = (m: unknown) => { pen.byte(OP.host); pen.text(JSON.stringify(m)) }, usual = (1000 / (p.fps ?? 60)) * UNIT
  host(INIT); host({ t: 'seed', seed: p.seed })
  let chance = p.seed, at = 0, stirs = 0
  // Every 20 seconds a fresh number, as from the server.
  while (at < seconds * 1000 * UNIT) {
    chance = (Math.imul(chance, 1664525) + 1013904223) >>> 0
    const took = Math.round(usual * (0.9 + (0.2 * chance) / 2 ** 32)); pen.byte(OP.frame); pen.uint(took); at += took
    if (at > (stirs + 1) * 20_000 * UNIT) host({ t: 'luck', n: ++stirs, v: p.seed * 7919 + stirs })
  }
  return wrap({ v: 1, seed: 1, t0: 1000 * UNIT, d0: Date.UTC(2026, 0, 1), w: VIEW.width, h: VIEW.height, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1, ...(p.save && { save: p.save }) }, pen.bytes())
}

// ---- Looking into a run ----------------------------------------------------------

/**
 * Goes behind main.js and test.js of the build, never into the files of the template. It hands the game on as it is and
 * writes down once a second what is so. "steps" is a sum of every number of every step, so nothing slips through in between.
 */
const WATCHER = `
const partsWatch = (game) => {
  const W = window.parts = { rows: [], moments: [], said: [], end: null, ready: false, pictures: 0, run: 0, ctx: null }
  const f = new Float64Array(1), u = new Uint32Array(f.buffer)
  let steps = 0, chance = 0, drawn = 0, n = 0
  const mix = (h, v) => { f[0] = typeof v === 'number' ? v : v ? 1 : 0; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ (h >>> 13) ^ u[1], 16777619); return (h ^ (h >>> 16)) >>> 0 }
  // Chance of the run, without what sounds and effects take from the browser (partsAside, where that is counted).
  const random = Math.random; Math.random = () => { const was = window.partsAside, v = random(); if (window.partsAside === was) { chance = mix(chance, v); drawn++ } return v }
  const of = (h, b) => { if (!b) return h; const p = b.position ?? b.object?.position; if (p) h = mix(mix(mix(h, p.x), p.y), p.z); return mix(mix(mix(h, b.yaw), b.health), b.speed) }
  const all = (h, list) => { for (const b of list ?? []) h = of(h, b); return h }
  const at = (ctx) => Math.round(ctx.time.now * 1000) / 1000
  const listen = (ctx, o, names, tell) => { for (const k of names) { const was = o?.[k]; if (typeof was === 'function') o[k] = function (...a) { if (tell(k, a) !== false) W.run === 1 && !W.end && W.said.length < 20000 && W.said.push([at(ctx), k, a.filter((x) => typeof x === 'string' || typeof x === 'number').join(' ').slice(0, 120)]); return was.apply(this, a) } } }
  const note = (ctx) => {
    const p = ctx.player, others = all(all(all(7, ctx.vehicles), ctx.mobs?.list ?? ctx.mobs?.all), ctx.room?.seats?.map((s) => s.player))
    steps = mix(mix(mix(of(mix(steps, others), p), ctx.run.score), ctx.run.lives), ctx.rng.s); if (++n % 60) return
    const q = p?.position
    W.rows.push({ t: n / 60, clock: ctx.time.now, score: ctx.run.score, lives: ctx.run.lives, x: q?.x ?? null, y: q?.y ?? null, z: q?.z ?? null, yaw: p?.yaw ?? null, health: p?.health ?? null, speed: p?.speed ?? null, others, seed: ctx.rng.s ?? null, chance, drawn, steps })
  }
  const as = (fn, was) => (was && (fn.toString = () => String(was)), fn)
  return {
    ...game,
    setup: as(async function (ctx) {
      W.ctx = ctx
      const moment = ctx.moment; ctx.moment = (key, value) => { if (W.run === 1 && ctx.run.active) W.moments.push([at(ctx), key, String(value ?? '')]); return moment(key, value) }
      listen(ctx, ctx.hud, ['toast', 'banner', 'prompt', 'shout'], (k, a) => k !== 'prompt' || a[0] !== null); listen(ctx, ctx.audio, ['play', 'music'], () => true)
      await game.setup.call(this, ctx)
      // The engine calls this at the start of every picture.
      const poll = ctx.input.poll; ctx.input.poll = function (dt) { window.partsSow?.(++W.pictures); window.partsRing?.(ctx.time.real * 1000); return poll.call(this, dt) }
      W.ready = true
    }, game.setup),
    // Only the first run counts. The test player begins another one when a tape goes on.
    startRun: as(function (ctx) { W.run++; steps = chance = drawn = n = 0; return game.startRun.call(this, ctx) }, game.startRun),
    update: as(function (dt, ctx) { game.update.call(this, dt, ctx); if (ctx.run.active && W.run === 1) note(ctx) }, game.update),
    endRun: as(function (ctx) { const facts = game.endRun?.call(this, ctx); W.end ??= { t: at(ctx), score: ctx.run.score, facts: JSON.stringify(facts ?? null) }; return facts }, game.endRun),
  }
}
`
const watched = (code: string) => {
  const m = [...code.matchAll(/export\s*\{\s*([\w$]+) as default\s*\};?/g)].at(-1)
  if (!m) throw new Error('The end of the build looks different now, see watched() in scripts/parts-runs.ts')
  return `${code.slice(0, m.index)}${WATCHER}const partsGame = partsWatch(${m[1]});\nexport { partsGame as default };\n${code.slice(m.index + m[0].length)}`
}

interface Built { name: string; dir: string; manifest: Manifest; /** Of everything in the template, and of the engine it runs on. */ files: string; engine: string }
const sum = (all: string[]) => { const h = createHash('sha256'); for (const f of all) h.update(readFileSync(f)); return h.digest('hex').slice(0, 16) }
async function build(name: string): Promise<Built> {
  const from = o.from ? path.resolve(o.from) : path.join(root, 'games/templates', name), b = await bundle(from), m = readManifest(from)
  if ('errors' in b) throw new Error(`${name} cannot be built. ${b.errors.map((e) => `${e.file}${e.line ? `:${e.line}` : ''} ${e.message}`).join('; ')}`)
  if ('error' in m) throw new Error(m.error)
  const dir = mkdtempSync(path.join(tmpdir(), 'ploot-partsruns-'))
  writeBundle(dir, { ...b, code: watched(b.code), test: { ...b.test, code: watched(b.test.code) } })
  cpSync(path.join(from, 'manifest.json'), path.join(dir, 'manifest.json'))
  if (existsSync(path.join(from, 'assets'))) cpSync(path.join(from, 'assets'), path.join(dir, 'assets'), { recursive: true })
  const files = readdirSync(from, { recursive: true }).map(String).sort().map((f) => path.join(from, f)).filter((f) => statSync(f).isFile()), file = ENGINE_FILES[m.manifest.look]
  return { name, dir, manifest: m.manifest, files: sum(files), engine: sum([path.join(root, 'public/engine/v1', file), path.join(root, TESTER_ENGINE, 'v1', file)]) }
}

// ---- Playing a tape --------------------------------------------------------------

/** The page around the game, as in ai/again.ts, and it counts what the game takes from the browser's own chance, which is the same row every time. */
const answers = (tape: string, setup: GameSetup) => `${CHANCE}
${TIMERS}
${STILL}
if (window === top) {
  window.errors = []; const tape = ${JSON.stringify(tape)}, setup = ${JSON.stringify(setup)}
  addEventListener('message', (e) => {
    const f = document.getElementById('game'), m = e.data; if (!f || e.source !== f.contentWindow || typeof m !== 'object' || !m) return
    const say = (x, more) => e.source.postMessage(x, '*', more)
    if (m.t === 'hello') say({ t: 'setup', ...setup })
    else if (m.t === 'again') { const b = Uint8Array.from(atob(tape), (c) => c.charCodeAt(0)).buffer; say({ t: 'again', tape: b }, [b]) }
    else if (m.t === 'againSize') { f.style.width = m.w + 'px'; f.style.height = m.h + 'px'; requestAnimationFrame(() => setTimeout(() => say({ t: 'againSize' }), 0)) }
    else if (m.t === 'error' && window.errors.length < 50) window.errors.push(m.phase + ': ' + m.message)
    else if (m.t === 'againEnd') window.againEnd ??= m
  })
}`
/** Chance of the browser is the same row in the same picture every time. A new one in every picture, because three.js takes some of it whenever a file has arrived. */
const CHANCE = `if (window !== top) { let s = 7; window.partsAside = 0; window.partsSow = (n) => { s = Math.imul(n + 7, 2654435761) >>> 0 }; Math.random = () => { window.partsAside++; s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32 } }`
/**
 * Some sounds wait for the browser's own timer (soon() in engine-real), and that goes by the clock on the wall while a tape goes
 * by twenty times as fast. Here those timers follow the run as soon as the game is built.
 * A game that still waits for one of them before its first picture (blocks) gets them one by one after three seconds.
 * STILL: the clock that measures how long our own code takes hardly moves. How many sounds are ready in time depends on it.
 */
const TIMERS = `if (window !== top) {
  const real = setTimeout.bind(window), ready = () => window.parts?.ready === true; let wait = [], now = 0, n = 5e8
  window.setTimeout = (fn, ms = 0, ...a) => { const t = { id: ++n, at: now + Math.max(0, Number(ms) || 0), fn: () => fn(...a) }; wait.push(t); if (!ready()) real(() => { if (!ready() && wait.includes(t)) { wait.splice(wait.indexOf(t), 1); t.fn() } }, ms); return n }
  window.clearTimeout = (id) => { wait = wait.filter((x) => x.id !== id) }
  window.partsRing = (t) => { now = t; const due = wait.filter((x) => x.at <= t); if (due.length) { wait = wait.filter((x) => x.at > t); for (const x of due) x.fn() } }
  let since = 0; const look = setInterval(() => { if (window.parts?.pictures) return clearInterval(look); if (!ready()) return; since ||= Date.now(); if (Date.now() - since < 3000 || !wait.length) return; const t = wait.reduce((a, b) => (b.at < a.at || (b.at === a.at && b.id < a.id) ? b : a)); wait.splice(wait.indexOf(t), 1); t.fn() }, 1)
}`
const STILL = `if (window !== top) { const clock = performance.now.bind(performance); let still = 1e6; performance.now = () => (window.parts?.ready ? still += 1 / 2048 : clock()) }`
const inside = (page: Page): Frame => { const f = page.frames().find((x) => x !== page.mainFrame()); if (!f) throw new Error('The page of the game is gone'); return f }

interface Kept { plan: Plan; setup: GameSetup; /** Packed, in base64. */ tape: string; played: Played; /** Seconds it took on this machine. */ took?: number }
interface Again { played: Played; ms: number }
async function again({ context, url }: Stage, k: Pick<Kept, 'plan' | 'setup' | 'tape'>): Promise<Again> {
  const page = await context.newPage(), from = Date.now()
  try {
    const { head } = unwrap(await unpack(new Uint8Array(Buffer.from(k.tape, 'base64'))))
    await page.setViewportSize({ width: head.w, height: head.h })
    await page.addInitScript(answers(k.tape, k.setup))
    await page.goto(url(k.plan.keys ? 'again' : 'trial'))
    for (const until = Date.now() + 200_000; Date.now() < until; await sleep(50)) {
      const end = JSON.parse(await page.evaluate("window.againEnd ? JSON.stringify([window.againEnd, window.errors]) : 'null'") as string) as [{ why: string; ms: number; runs: { score: number }[] }, string[]] | null
      if (!end) continue
      if (end[0].why !== 'end') throw new Error(`The tape was not played to its end: ${end[0].why}`)
      const w = JSON.parse(await inside(page).evaluate('JSON.stringify({ rows: parts.rows, moments: parts.moments, said: parts.said, end: parts.end })') as string) as Pick<Played, 'rows' | 'moments' | 'said' | 'end'>
      if (w.rows.length < 3) throw new Error(`No run began${end[1].length ? `. ${end[1].join('; ')}` : ''}`)
      return { played: { ...w, score: end[0].runs[0]?.score ?? null, errors: end[1] }, ms: Date.now() - from }
    }
    throw new Error('The run did not come to its end')
  } finally { await Promise.race([page.close().catch(() => {}), sleep(5000)]) }
}
const stage = <T>(b: Built, visit: (s: Stage) => Promise<T>) => onStage(`parts-${b.name}`, b.dir, { viewport: VIEW, deviceScaleFactor: 1 }, undefined, visit, { own: true, args: ['--js-flags=--max-old-space-size=1536'] })
const line = (p: Played) => `score ${p.score ?? p.rows.at(-1)?.score ?? 0}, ${p.end ? `over after ${p.end.t} s` : `${p.rows.length} s`}, ${p.moments.length} moments (${new Set(p.moments.map((m) => m[1])).size} kinds), ${p.said.length} texts and sounds`

// ---- Record ----------------------------------------------------------------------

/** Holds the gas and steers down the middle, for a race: keys that are pressed anyhow never get around a bend. Read in the page, pressed by the browser. */
const DRIVE = `(() => {
  const c = window.parts?.ctx?.player, R = c?.course, o = c?.spot; if (!R?.bends || !o || !parts.ctx.run.active) return null
  const V = Math.max(c.speed, 5), at = (m) => Math.round((o.s + m) / R.step) % R.count, aside = c.velocity.x * Math.cos(o.yaw) - c.velocity.z * Math.sin(o.yaw)
  let bend = 0, worst = 0; for (let k = 0; k < 6; k++) bend += R.bends[at(V * 0.55 * (k + 0.5) / 6)] / 6
  for (let m = 0; m < 30 + V * 1.6; m += 6) worst = Math.max(worst, Math.abs(R.bends[at(m)]))
  const miss = o.side + aside * 0.55 - (bend - (c.aside * 9.81) / (V * V)) * V * V * 0.15, stop = V > Math.sqrt(11 / Math.max(worst, 1e-3)) + 1
  return [stop ? 'KeyS' : 'KeyW', ...(miss > 0.7 ? ['KeyD'] : miss < -0.7 ? ['KeyA'] : [])]
})()`
function driver() {
  let down: string[] = [], turn = 0
  return {
    async play(page: Page) {
      const keys = await inside(page).evaluate(DRIVE).catch(() => null) as string[] | null ?? []
      for (const k of down) if (!keys.includes(k)) await page.keyboard.up(k)
      for (const k of keys) if (!down.includes(k)) await page.keyboard.down(k)
      down = keys
      // The other keys as well: camera, looking back, handbrake, back on the road.
      if (keys.length && ++turn % 400 === 0) await page.keyboard.press(['KeyC', 'KeyV', 'Space', 'KeyC', 'KeyR'][(turn / 400 - 1) % 5]!, { delay: 200 })
      await page.waitForTimeout(12)
    },
  }
}

async function record(b: Built) {
  const folder = path.join(store, b.name), plans = plansOf(b.manifest).filter((p) => !o.only || p.name.includes(o.only))
  mkdirSync(folder, { recursive: true })
  const made: (Omit<Kept, 'played'> & { live: number })[] = [], seen = new Set<string>()
  for (const plan of plans.filter((p) => p.keys)) {
    const film = await filmVisit(`parts-${b.name}`, b.dir, { seconds: plan.seconds, runs: 1, setup: setupOf(plan), most: plan.seconds * 2000 + 120_000, ...(b.name === 'motorsport' && { hands: driver() }) })
    if (!film) { console.log(`${b.name}/${plan.name}: no run came to its end, left out`); process.exitCode = 1; continue }
    made.push({ plan, live: film.told.runs[0]!.score, setup: film.setup, tape: Buffer.from(await pack(film.tape)).toString('base64') })
  }
  await stage(b, async (s) => {
    for (const plan of plans) try {
      const setup = setupOf(plan), key = made.find((m) => m.plan === plan); if (plan.keys && !key) continue
      const tapeFor = async (seconds: number) => Buffer.from(await pack(timeOnly(plan, seconds))).toString('base64')
      let k: Omit<Kept, 'played'> = key ? { plan, setup: key.setup, tape: key.tape } : { plan, setup, tape: await tapeFor(plan.seconds + 3) }
      let first = await again(s, k)
      // A run that was over early needs no more tape than that.
      if (!key && first.played.end && first.played.end.t < plan.seconds - 4) { k = { ...k, tape: await tapeFor(first.played.end.t + 6) }; first = await again(s, k) }
      const second = await again(s, k), off = differences(first.played, second.played)
      const kept: Kept = { ...k, played: first.played, took: Math.round(first.ms / 100) / 10 }
      writeFileSync(path.join(folder, `${plan.name}.json`), JSON.stringify({ ...kept, files: b.files, engine: b.engine }))
      console.log(`${b.name}/${plan.name}: ${line(first.played)}, played in ${(first.ms / 1000).toFixed(1)} s${first.played.errors.length ? `, ERRORS ${first.played.errors.join('; ')}` : ''}`)
      for (const m of first.played.moments) seen.add(m[1])
      if (key && key.live !== first.played.score) { process.exitCode = 1; console.log(`  THE PLAYER HAD ANOTHER SCORE: ${key.live}`) }
      if (off.length && !onlyShifted(off, first.played, second.played)) { process.exitCode = 1; console.log(`  NOT THE SAME TWICE with the same files, so it proves nothing:\n    ${describe(off).join('\n    ')}`) }
    } catch (e) { process.exitCode = 1; rmSync(path.join(folder, `${plan.name}.json`), { force: true }); console.log(`${b.name}/${plan.name}: LEFT OUT. ${(e as Error).message.split('\n')[0]}`) }
  })
  const never = b.manifest.moments.filter((m) => !seen.has(m.key)).map((m) => m.key)
  console.log(`${b.name}: written to ${folder}${never.length && !o.only ? `. Moments that none of these runs has: ${never.join(', ')}` : ''}`)
}

// ---- Check -----------------------------------------------------------------------

async function check(b: Built) {
  const folder = path.join(store, b.name), names = existsSync(folder) ? readdirSync(folder).filter((f) => f.endsWith('.json') && (!o.only || f.includes(o.only))) : []
  if (!names.length) throw new Error(`There are no runs in ${folder}. Write them down first: npx tsx scripts/parts-runs.ts record ${b.name}`)
  const began = Date.now(); let bad = 0, shifted = 0, seconds = 0, engine = false
  await stage(b, async (s) => {
    for (const f of names) {
      const k = JSON.parse(readFileSync(path.join(folder, f), 'utf8')) as Kept & { engine: string }, now = await again(s, k).catch((e: Error) => e)
      engine ||= k.engine !== b.engine
      if (now instanceof Error) { bad++; console.log(`${b.name}/${k.plan.name}: DOES NOT PLAY. ${now.message.split('\n')[0]}`); continue }
      let off = differences(k.played, now.played); seconds += now.played.rows.length
      if (onlyShifted(off, k.played, now.played)) { shifted++; off = [] }
      if (off.length) { bad++; console.log(`${b.name}/${k.plan.name}: OTHER\n    ${[...describe(off), ...soundsOff(k.played, now.played).slice(0, 4).map((x) => `sounds: ${x}`)].join('\n    ')}`) } else console.log(`${b.name}/${k.plan.name}: same. ${line(now.played)}`)
    }
  })
  if (engine) console.log(`${b.name}: the engine is another one than when the runs were written down, so a difference can also come from there.`)
  if (shifted) console.log(`${b.name}: in ${shifted} of them some sounds came a few pictures earlier or later. That also happens with the same files, and nothing of the game hangs on it.`)
  if (bad) process.exitCode = 1
  console.log(`${b.name}: ${bad ? `${bad} of ${names.length} runs are DIFFERENT` : `all ${names.length} runs are exactly the same`}, ${seconds} s of play in ${Math.round((Date.now() - began) / 1000)} s`)
}

// ---- Look ------------------------------------------------------------------------

/**
 * A browser whose clock only goes on when we say so: every picture is 1/60 s after the one before, however long it took, and
 * chance is the same row every time. A tape counts in sixteenths of a millisecond, so that 1/60 is made of whole ones. So the same second of a run is the same picture. While the game loads the real clock goes.
 */
const HAND = `${CHANCE}
${TIMERS}
if (window !== top) {
  const real = requestAnimationFrame.bind(window), clock = performance.now.bind(performance), date = Date.now.bind(Date), line = new MessageChannel()
  let queue = [], now = 0, n = 0
  const held = () => window.parts?.ready === true && (now ||= 600000), go = (t) => { const all = queue; queue = []; for (const f of all) if (f.fn) f.fn(t) }
  performance.now = () => (held() ? now : clock()); Date.now = () => (held() ? 1767225600000 + now : date())
  window.requestAnimationFrame = (fn) => { queue.push({ id: ++n, fn }); return n }; window.cancelAnimationFrame = (id) => { const f = queue.find((x) => x.id === id); if (f) f.fn = null }
  const load = (t) => { if (held()) return; go(t); real(load) }; real(load)
  document.hasFocus = () => true
  // Banners and menus move by CSS, which has a clock of its own.
  const born = new WeakMap(), moves = () => { for (const a of document.getAnimations()) { if (!born.has(a)) { born.set(a, now); a.pause() } const t = now - born.get(a), end = Number(a.effect?.getComputedTiming().endTime); if (t >= end) a.finish(); else a.currentTime = t } }
  const breath = () => new Promise((r) => { line.port1.onmessage = () => r(); line.port2.postMessage(0) })
  window.partsGo = async (count) => { for (let i = 0; i < count;) { if (!queue.length) { await new Promise((r) => real(r)); continue } i++; now += 16.6875; go(now); moves(); await breath() } }
  window.partsShown = () => new Promise((r) => real(() => real(r)))
  // The graphics card works on its own, so a point of the picture is read: that waits for it.
  window.partsCost = async (count) => { const gl = parts.ctx.renderer.three.getContext(), wait = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)), all = []; wait(); for (let i = 0; i < count; i++) { const from = clock(); await partsGo(1); wait(); all.push(clock() - from) } return all.sort((a, b) => a - b)[count >> 1] }
}`
interface Shot extends Look { picture: Buffer; /** The run up to this picture. */ played: Played }

async function shoot({ context, url }: Stage, p: Plan): Promise<Shot[]> {
  const page = await context.newPage(), out: Shot[] = []
  try {
    await page.addInitScript(`${HAND}\nif (window === top) { const setup = ${JSON.stringify({ t: 'setup', ...setupOf(p), ...(p.save && { save: p.save }) })}; addEventListener('message', (e) => { if (e.data?.t === 'hello') e.source.postMessage(setup, '*') }) }`)
    await page.goto(url('bot'))
    const send = (m: unknown) => page.evaluate((x) => (window as unknown as { send: (m: unknown) => void }).send(x), m), f = inside(page), go = (n: number) => f.evaluate(`partsGo(${n})`)
    let running = false, over = false
    // What was said has to be there before the next picture, on both sides, or it comes at another moment every time.
    const hear = async () => { await f.evaluate('partsShown()'); let told = false; for (const m of JSON.parse(await page.evaluate('take()') as string) as { t?: string; seal?: { n: number; why: string } }[]) {
      if (m?.t === 'ready') { await send(INIT); told = true }
      if (m?.t === 'play') { await send({ t: 'seed', seed: p.seed }); told = true }
      if (m?.t === 'runStart') running = true
      if (m?.t === 'runEnd' || m?.t === 'stuck') over = true
      if (m?.t === 'seal' && m.seal?.why === 'time') { await send({ t: 'luck', n: m.seal.n, v: p.seed * 7919 + m.seal.n }); told = true }
    } if (told) await f.evaluate('partsShown()') }
    for (const until = Date.now() + 120_000; !(await f.evaluate('window.parts?.ready === true').catch(() => false));) { if (Date.now() > until) throw new Error('The game did not get ready'); await sleep(200) }
    for (let i = 0; !running; i++) { if (i > 600) throw new Error('No run began'); await go(1); await hear() }
    let at = 0
    for (const second of p.look!) {
      // One second after the other, so the numbers of the server always come at the same picture.
      while (at < second * 60 && !over) { await go(60); at += 60; await hear() }
      if (over) { console.log(`  ${p.name}: the run was over before second ${second}`); break }
      await f.evaluate('partsShown()')
      const picture = await page.screenshot()
      const [calls, triangles, w] = JSON.parse(await f.evaluate('JSON.stringify([parts.ctx.renderer.drawCalls, parts.ctx.renderer.triangles, { rows: parts.rows, moments: parts.moments, said: parts.said, end: parts.end }])') as string) as [number, number, Played]
      const ms = await f.evaluate('partsCost(60)') as number; at += 60; await hear()
      out.push({ name: `${p.name}-${second}`, ms: Math.round(ms * 100) / 100, calls, triangles, picture, played: { ...w, score: null, errors: [] } })
    }
    return out
  } finally { await Promise.race([page.close().catch(() => {}), sleep(5000)]) }
}

async function look(b: Built) {
  const folder = path.join(store, b.name, 'look'), before = path.join(folder, 'before'), first = o.new === '1' || !existsSync(path.join(before, 'look.json')), to = first ? before : path.join(folder, 'after')
  rmSync(to, { recursive: true, force: true }); mkdirSync(to, { recursive: true })
  const plans = plansOf(b.manifest).filter((p) => p.look), shots = await stage(b, async (s) => { const all: Shot[] = []; for (const p of plans) all.push(...await shoot(s, p)); return all })
  for (const s of shots) writeFileSync(path.join(to, `${s.name}.png`), s.picture)
  writeFileSync(path.join(to, 'look.json'), JSON.stringify(shots.map(({ picture: _, ...s }) => s)))
  if (first) { for (const s of shots) console.log(`${b.name}/${s.name}: ${s.ms.toFixed(1)} ms, ${s.calls} draw calls, ${s.triangles} triangles`); console.log(`${b.name}: ${shots.length} pictures "before" in ${before}`); return }
  const was = JSON.parse(readFileSync(path.join(before, 'look.json'), 'utf8')) as Omit<Shot, 'picture'>[], raw = (f: string | Buffer) => sharp(f).removeAlpha().raw().toBuffer(); let bad = 0
  for (const w of was) {
    const s = shots.find((x) => x.name === w.name); if (!s) { bad++; console.log(`${b.name}/${w.name}: MISSING`); continue }
    const p = pixels(await raw(path.join(before, `${w.name}.png`)), await raw(s.picture)), { wrong, slower } = compareLook(w, s, p), off = differences(w.played, s.played); if (wrong.length) bad++
    console.log(`${b.name}/${w.name}: ${wrong.length ? `OTHER. ${wrong.join('; ')}` : 'looks the same'}${off.length ? `, and the run itself is not the same any more. ${describe(off, 3).join('; ')}` : ''} (${(p.changed * 100).toFixed(2)}% of the picture, ${s.calls} draw calls, ${s.triangles} triangles, ${w.ms.toFixed(1)} and now ${s.ms.toFixed(1)} ms)${slower ? ` SLOWER: ${slower}` : ''}`)
  }
  if (bad) process.exitCode = 1
  console.log(`${b.name}: ${bad ? `${bad} of ${was.length} pictures are DIFFERENT` : `all ${was.length} pictures look the same`}. Before and after: ${folder}`)
}

const todo = { record, check, look }[what]
if (!todo || !rest.length) { console.error('npx tsx scripts/parts-runs.ts record|check|look <template...>'); process.exit(1) }
for (const name of rest) {
  let b: Built | undefined
  try { b = await build(name); await todo(b) } catch (e) { process.exitCode = 1; console.log(`${name}: FAILED. ${(e as Error).message}`) } finally { if (b) rmSync(b.dir, { recursive: true, force: true, maxRetries: 5 }) }
}
process.exit()
