import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { playedOnTape, somebodyPlayed, tapeLie } from '../src/lib/fair'
import { playAgain } from '../src/lib/server/ai/again'
import { bundle, writeBundle } from '../src/lib/server/ai/policy'
import { filmVisit } from '../src/lib/server/fair/film'

// Plays games with keys and mouse and plays the tape again, to see if the same
// scores come out, and if the tape fits what the page knows. No wallet, no database, no network.
//   npx tsx scripts/again-check.ts                every template, one visit
//   npx tsx scripts/again-check.ts runner 3       this one, three visits
// SECONDS=60 for longer runs.

async function visit(game: string, dir: string, n: number, seconds: number) {
  const film = await filmVisit(`check-${game}`, dir, { seconds, n })
  if (!film) return console.log(`${game.padEnd(10)} no run was finished`)
  const { pieces, tape, told, truth, setup, size: [width, height] } = film, t = Date.now()
  const [again] = await playAgain(`check-${game}`, dir, [{ tape, setup }])
  const lie = tapeLie(told, truth), off = told.runs.map((r, i) => Math.round(truth.runs[i]!.tookMs! - (r.end - r.seedAt)))
  console.log(`${game.padEnd(10)} ${lie ? `DOES NOT FIT  ${lie}` : 'fits  '} our clock and the tape differ by ${off.join(' and ')} ms`)
  if (lie) { process.exitCode = 1; console.log('           the page said', told.page.map((p) => `${String(p.m.t)} at ${Math.round(p.at)}`).join(', ')) }
  const small = pieces.reduce((s, p) => s + p.length, 0)
  if (!again!.ok) { process.exitCode = 1; return console.log(`${game.padEnd(10)} OTHER  ${again!.why}`) }
  for (const [i, r] of told.runs.entries()) {
    const a = again!.runs[i], same = a?.score === r.score, luck = a?.seed === undefined || a.seed === truth.runs[i]!.seed
    if (!same || !luck) process.exitCode = 1
    if (!luck) console.log(`${game.padEnd(10)} OTHER  it began with a seed that the page did not give`)
    console.log(`${game.padEnd(10)} ${same ? 'same ' : 'OTHER'}  ${width}x${height}  score ${r.score} and ${a?.score}  ${Math.round(r.seconds)} s of play  ${a?.apart === null ? 'the same all the way' : `apart from second ${a?.apart}`}  ${somebodyPlayed(playedOnTape(r)) ? 'played' : 'nobody played'}`)
  }
  console.log(`${' '.repeat(10)} tape ${(small / 1024).toFixed(1)} KB, played again in ${(again!.ms / 1000).toFixed(1)} s, ${((Date.now() - t) / 1000).toFixed(1)} s with the browser`)
}

const root = path.resolve(import.meta.dirname, '../games/templates')
const games = process.argv[2] ? [process.argv[2]] : readdirSync(root).filter((g) => statSync(path.join(root, g)).isDirectory())
for (const g of games) {
  const b = await bundle(path.join(root, g))
  if ('errors' in b) { console.log(g, b.errors); process.exitCode = 1; continue }
  const dir = mkdtempSync(path.join(tmpdir(), 'ploot-again-'))
  try {
    writeBundle(dir, b)
    cpSync(path.join(root, g, 'manifest.json'), path.join(dir, 'manifest.json'))
    if (existsSync(path.join(root, g, 'assets'))) cpSync(path.join(root, g, 'assets'), path.join(dir, 'assets'), { recursive: true })
    for (let n = 0; n < Number(process.argv[3] ?? 1); n++) await visit(g, dir, n, Number(process.env.SECONDS ?? 30))
  } finally { rmSync(dir, { recursive: true, force: true }) }
}
process.exit()
