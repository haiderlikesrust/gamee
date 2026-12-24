import { appendFileSync, cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { BRIDGE_VERSION, type GameSetup } from '../src/lib/bridge'
import { playAgain } from '../src/lib/server/ai/again'
import { bundle, writeBundle } from '../src/lib/server/ai/policy'
import { OP, Pen, UNIT, wrap } from '../src/lib/tape-form'

// How much luck there is in a game: does the course that somebody gets decide the score, or how he plays?
// The test player plays every course several times, about fifty times faster than life. He looks away now and then, so no
// two of his runs are alike. What the courses explain of the differences is luck, the rest is play.
//   npx tsx scripts/luck.ts                    every template, 40 courses, three times each
//   npx tsx scripts/luck.ts dash,runner 20 3   these two, 20 courses, three times each
// MINUTES=2 for the length of a run. LUCK_LOG=file keeps every score.

const { trunc } = Math, folder = path.resolve(import.meta.dirname, '../games/templates')
const all = readdirSync(folder).filter((g) => statSync(path.join(folder, g)).isDirectory())
const games = process.argv[2] ? process.argv[2].split(',') : all, courses = Number(process.argv[3] ?? 40), times = Number(process.argv[4] ?? 3), minutes = Number(process.env.MINUTES ?? 2)
const setup: GameSetup = { dials: {}, look: {}, minutes }
const tier = { id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }

/** A visit where nobody presses anything: who plays, on which courses, and then only time. */
function hours(seeds: number[]): Uint8Array {
  const p = new Pen(), dt = Math.round((1000 / 60) * UNIT)
  p.byte(OP.host); p.text(JSON.stringify({ t: 'init', v: BRIDGE_VERSION, symbol: 'TEST', player: { balance: 0, tier, groups: [], badges: [], inventory: {} }, items: [], tiers: [tier], muted: true, practice: false, spots: [], rules: [] }))
  p.byte(OP.host); p.text(JSON.stringify({ t: 'trial', seeds }))
  for (let n = 0, most = seeds.length * (minutes * 60 + 40) * 60; n < most; n++) { p.byte(OP.frame); p.uint(dt) }
  return wrap({ v: 1, seed: 1, t0: 1000 * UNIT, d0: Date.UTC(2026, 0, 1), w: 1280, h: 720, dpr: 1, touch: false, fingers: 0, focus: true, quality: 2, scale: 1 }, p.bytes())
}
const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length

for (const g of games) {
  const b = await bundle(path.join(folder, g))
  if ('errors' in b) { console.log(g, b.errors); process.exitCode = 1; continue }
  const dir = mkdtempSync(path.join(tmpdir(), 'ploot-luck-')), got = new Map<number, number[]>(), began = Date.now()
  try {
    writeBundle(dir, b)
    cpSync(path.join(folder, g, 'manifest.json'), path.join(dir, 'manifest.json'))
    if (existsSync(path.join(folder, g, 'assets'))) cpSync(path.join(folder, g, 'assets'), path.join(dir, 'assets'), { recursive: true })
    // Spread over the whole range, and the same ones every time.
    const seeds = Array.from({ length: courses }, (_, i) => (Math.imul(i + 1, 0x9e3779b1) >>> 0) || 1)
    let left = Array.from({ length: times }, () => seeds).flat(), at = 8, failed = 0
    while (left.length) {
      const now = left.slice(0, at), [a] = await playAgain(`luck-${g}`, dir, [{ tape: hours(now), setup, main: 'test.js', trial: true }], undefined, { own: true })
      if (!a!.ok) { if (++failed > 6) throw new Error(`${g}: ${a!.why}`); at = Math.max(1, trunc(at / 2)); continue }
      for (const r of a!.runs) { got.set(r.seed!, [...(got.get(r.seed!) ?? []), r.score]); if (process.env.LUCK_LOG) appendFileSync(process.env.LUCK_LOG, `${g} ${r.seed} ${r.score}\n`) }
      if (a!.runs.length < now.length) throw new Error(`${g}: only ${a!.runs.length} of ${now.length} runs ended`)
      if (a!.ms < 45_000) at = Math.min(24, trunc(at * 1.5))
      left = left.slice(now.length)
    }
    // How much of the differences is between courses, and how much within them.
    const rows = [...got.values()], every = rows.flat(), m = mean(every), k = times, n = rows.length
    const within = rows.reduce((s, r) => s + r.reduce((q, v) => q + (v - mean(r)) ** 2, 0), 0) / Math.max(1, n * (k - 1)), between = (k * rows.reduce((s, r) => s + (mean(r) - m) ** 2, 0)) / Math.max(1, n - 1)
    const course = Math.max(0, (between - within) / k), share = course / (course + within || 1), sure = between > 0 ? Math.max(0, 1 - within / between) : 0
    // The average of three runs also holds play. Drawn towards the middle by that much, only the course is left.
    const sorted = rows.map(mean).sort((x, y) => x - y), tenth = Math.max(1, Math.round(n / 10)), low = mean(sorted.slice(0, tenth)), high = mean(sorted.slice(-tenth)), fair = (v: number) => m + (v - m) * Math.sqrt(sure)
    const seen = high / Math.max(1, low), luck = fair(high) / Math.max(1, fair(low))
    console.log(`${g.padEnd(8)} ${n} courses x ${k}, ${minutes} min: average ${Math.round(m)}, one run to the next +-${Math.round((Math.sqrt(within) / m) * 100)}%, one course to the next +-${Math.round((Math.sqrt(course) / m) * 100)}%, courses explain ${Math.round(share * 100)}%, best tenth ${seen.toFixed(2)} times the worst (without play ${luck.toFixed(2)})${luck > 1.5 && share > 1 / 3 ? '  TOO MUCH LUCK' : ''}  ${Math.round((Date.now() - began) / 1000)} s`)
  } catch (e) { console.log(`${g.padEnd(8)} FAILED ${(e as Error).message}`); process.exitCode = 1 } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
}
process.exit()
