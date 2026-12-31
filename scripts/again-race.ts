import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { Page } from 'playwright-core'
import { tapeLie } from '../src/lib/fair'
import { mostFor, playAgain } from '../src/lib/server/ai/again'
import { bundle, writeBundle } from '../src/lib/server/ai/policy'
import { filmVisit, type Filmed } from '../src/lib/server/fair/film'

// Drives a whole race of the template motorsport, boatrace, planerace or bikerace in a real browser, with keys, and plays the tape again: the same points, and in which
// time. again-check.ts presses anything, and with that nobody comes around the coast. No wallet, no database, no network.
//   npx tsx scripts/again-race.ts game=motorsport laps=1 pictures=60 trouble=0 runs=1 [keep=file | tape=file]
// trouble=1: the window loses the keyboard twice, somebody opens the menu, the picture freezes, Back is pressed.
// picture=0,0.7: starts with that quality and sharpness, as on a weak computer that was here before.
// keep writes the visit down and does not play it again; tape plays one that was kept, as often as copies says, in one browser.

const o = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=') as [string, string])), num = (k: string, d: number) => Number(o[k] ?? d)
const laps = num('laps', 1), pictures = num('pictures', 60), trouble = num('trouble', 0) === 1, runs = num('runs', 1), quit = num('quit', 0)
const root = path.resolve(import.meta.dirname, `../games/templates/${o.game ?? 'motorsport'}`), dir = mkdtempSync(path.join(tmpdir(), 'ploot-race-')), src = path.join(dir, 'src')
const look = o.picture ? { quality: Number(o.picture.split(',')[0]), scale: Number(o.picture.split(',')[1] ?? 1) } : null
const say = (...a: unknown[]) => console.log(`[laps ${laps}, ${pictures} pictures${trouble ? ', trouble' : ''}]`, ...a)

/** Which keys somebody holds who sees the road: gas, brake, left, right. Read in the page, pressed by the browser. */
const LOOK = `(() => {
  const race = window.plootRace?.(), e = race?.own; if (!e) return null
  if (e.time || race.over) return { t: race.t, keys: [], done: true }
  const c = e.craft, o = c.spot, R = c.course, V = Math.max(c.speed, 5), see = 0.55, at = (m) => Math.round((o.s + m) / R.step) % R.count, aside = c.velocity.x * Math.cos(o.yaw) - c.velocity.z * Math.sin(o.yaw)
  let bend = 0; for (let k = 0; k < 6; k++) bend += R.bends[at(V * see * (k + 0.5) / 6)] / 6
  const line = race.plan ? (R.line?.[at(V * see)] ?? 0) * 0.6 : 0, miss = o.side - line + aside * see - (bend - (c.aside * 9.81) / (V * V)) * V * V * see * see * 0.5, want = race.plan.speed[at(V * 0.45)] * 0.93, stop = V > want + 1
  return { t: race.t, way: e.way, place: e.place, keys: [stop ? 'KeyS' : 'KeyW', ...(miss > 0.7 ? ['KeyD'] : miss < -0.7 ? ['KeyA'] : [])], done: false }
})()`
const screenOf = `document.querySelector('.cg-screen [data-a=resume]') ? 'pause' : ''`

function hands() {
  let down: string[] = [], step = 0, turn = 0
  const plan = trouble ? [[12, 'blur'], [20, 'menu'], [30, 'freeze'], [40, 'back'], [55, 'blur']] as const : []
  const hold = async (page: Page, keys: string[]) => { for (const k of down) if (!keys.includes(k)) await page.keyboard.up(k); for (const k of keys) if (!down.includes(k)) await page.keyboard.down(k); down = keys }
  return {
    ready: (page: Page) => page.addInitScript(`if (window !== top) {
      const real = window.requestAnimationFrame.bind(window), setTimeout = window.setTimeout.bind(window); window.plootStill = 0
      // More pictures than the screen shows: some between two of its own, so the graphics card still sets the pace.
      let wait = [], owed = 0
      const show = (now) => { if (now < window.plootStill) return; const all = wait; wait = []; for (const f of all) f(now) }
      const screen = (t) => { real(screen); show(t); owed += ${pictures} / 60 - 1; const n = Math.floor(owed); owed -= n; for (let i = 1; i <= n; i++) setTimeout(() => show(performance.now()), (i * 16.7) / (n + 1) - 1) }
      real(screen); window.requestAnimationFrame = (f) => wait.push(f)
      window.plootAway = 0; const has = document.hasFocus.bind(document); document.hasFocus = () => performance.now() > window.plootAway
      Element.prototype.requestPointerLock = () => Promise.resolve()
    }`),
    async play(page: Page) {
      const f = page.frames().find((x) => x !== page.mainFrame()); if (!f) return
      if (await f.evaluate(screenOf) === 'pause') { await hold(page, []); await page.waitForTimeout(700); await f.locator('.cg-screen [data-a=resume]').first().click({ timeout: 3000 }).catch(() => {}); return }
      const s = await f.evaluate(LOOK) as { t: number; keys: string[]; done: boolean; place?: number; way?: number } | null
      if (!s || s.done) { await hold(page, []); await page.waitForTimeout(200); if (s && s.t < 1) step = 0; return }
      const now = plan[step]; if (now && s.t > now[0]) {
        step++; say(`at ${s.t.toFixed(1)}: ${now[1]}`)
        if (now[1] === 'blur') await f.evaluate('window.plootAway = performance.now() + 1500'); else if (now[1] === 'freeze') await f.evaluate('window.plootStill = performance.now() + 6000')
        else if (now[1] === 'menu') await page.keyboard.press('Escape'); else if (now[1] === 'back') await page.keyboard.press('KeyR')
      }
      if (quit && s.t > quit) { await hold(page, []); await page.keyboard.press('Escape'); await page.waitForTimeout(400); await f.locator('.cg-screen [data-a=end]').first().click({ timeout: 3000 }).catch(() => {}); return }
      if (++turn % 600 === 0) say(`t ${s.t.toFixed(0)} place ${s.place} way ${Math.round(s.way ?? 0)}`)
      await hold(page, s.keys); await page.waitForTimeout(12)
    },
  }
}

try {
  cpSync(root, src, { recursive: true })
  const b = await bundle(src); if ('errors' in b) throw new Error(JSON.stringify(b.errors))
  writeBundle(dir, b)
  // The hands have to see the race. The games themselves cannot reach out like that, so it goes into the finished file, the same for both times.
  const main = path.join(dir, 'main.js'), text = readFileSync(main, 'utf8'), put = text.replace(/createNet\(ctx, (race\w*)\)(?=[;\n])/, (all, name: string) => `window.plootRace = () => ${name}, ${all}`); if (put === text) throw new Error('main.js looks different now'); writeFileSync(main, put)
  cpSync(path.join(root, 'manifest.json'), path.join(dir, 'manifest.json'))
  let film: Pick<Filmed, 'tape' | 'setup'> & Partial<Filmed>
  if (o.tape) { const k = JSON.parse(readFileSync(o.tape, 'utf8')); film = { ...k, tape: new Uint8Array(Buffer.from(k.tape, 'base64')) } } else {
    const made = await filmVisit('race', dir, { seconds: laps * 180, runs, n: num('n', 0), setup: { dials: { laps }, minutes: 0, ...(look && { picture: { real: look, light: look } }) }, hands: hands(), most: runs * (laps * 200_000 + 60_000) + 120_000 })
    if (!made) throw new Error('no race came to its end')
    film = made
    // Our server never hears what the page remembered about the computer. The tape has to say it.
    delete (film.setup as { picture?: unknown }).picture
    const lie = tapeLie(film.told!, film.truth!); say(lie ? `THE TAPE DOES NOT FIT: ${lie}` : 'the tape fits', 'scores', film.truth!.runs.map((r) => r?.score).join(' '), 'seconds', film.told!.runs.map((r) => Math.round(r.seconds)).join(' '), 'tape', `${Math.round(film.tape.length / 1024)} KB`)
    if (o.keep) writeFileSync(o.keep, JSON.stringify({ setup: film.setup, told: { runs: film.told!.runs.map((r) => ({ score: r.score, seconds: r.seconds })) }, tape: Buffer.from(film.tape).toString('base64') }))
  }
  if (!o.keep) {
    const seconds = (film.told as { runs: { seconds: number; score: number }[] }).runs.reduce((q, r) => q + r.seconds, 0), copies = num('copies', 1), all = await playAgain('race', dir, Array.from({ length: copies }, () => ({ tape: film.tape, setup: film.setup, lasts: undefined })))
    for (const a of all) { if (!a.ok) { say('OTHER', a.why); process.exitCode = 1; continue }
      const same = a.runs.every((r) => r.score === r.said && r.apart === null); if (!same) process.exitCode = 1
      say(same ? 'SAME' : 'OTHER', a.runs.map((r) => `${r.score} said ${r.said} apart ${r.apart} breaks ${r.breaks}`).join('; '), `played again in ${(a.ms / 1000).toFixed(1)} s, allowed ${(mostFor(seconds * 1000) / 1000).toFixed(0)} s`) }
  }
} catch (e) { say((e as Error).stack); process.exitCode = 1 } finally { rmSync(dir, { recursive: true, force: true }) }
process.exit()
