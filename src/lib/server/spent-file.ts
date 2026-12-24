import { appendFile } from 'node:fs/promises'
import { appendFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { backupPlaces } from './backup-state'
import { kvGet } from './db'
import { dataPath } from './env'

// What the AI has cost, one line per charge, in a file beside the database. A restore leaves that file alone, so money
// that was spent after the copy was made is not spent a second time. Every line also goes to the places for copies at
// once, for the day on which this computer is gone. Only ledger.ts writes it, and only reconcile.ts reads it.

export interface Spent { gameId: string; jobId: string | null; ref: string; micros: number; note: string; at: number }

const NAME = 'spent.log'
/** In a place for copies, which two sites may share. */
const PLACE_NAME = /^spent-[\w-]+\.log$/

let told = false
const trouble = (where: string, e: unknown) => {
  if (!told) console.error(`[ai] what was spent could not be written to ${where}: ${(e as Error).message}`)
  told = true
}

export function noteSpent(s: Spent): void {
  const line = `${JSON.stringify(s)}\n`
  // The charge itself is in the database by now, so a full disk must not undo it.
  try { appendFileSync(dataPath(NAME), line) } catch (e) { trouble(dataPath(NAME), e) }
  const site = kvGet<string>('site.id')
  const to = site ? backupPlaces() : null
  // Not waited for: a slow or missing disk must not hold up a build.
  if (to) for (const place of [to.dir, to.mirror]) if (place) void appendFile(path.join(place, `spent-${site}.log`), line).catch((e: unknown) => trouble(place, e))
}

const linesOf = (file: string) => { try { return readFileSync(file, 'utf8').split('\n').filter(Boolean) } catch { return [] } }

/** Brings the lines that lie in these folders into the file of this site. For a computer that has nothing but the copies. */
export function gatherSpent(places: string[]): void {
  const mine = linesOf(dataPath(NAME))
  const all = new Set(mine)
  for (const place of places) {
    let names: string[] = []
    try { names = readdirSync(place).filter((n) => PLACE_NAME.test(n)) } catch { /* no such folder */ }
    for (const n of names) for (const line of linesOf(path.join(place, n))) all.add(line)
  }
  if (all.size === mine.length) return
  mkdirSync(path.dirname(dataPath(NAME)), { recursive: true })
  writeFileSync(dataPath(NAME), [...all, ''].join('\n'))
}

export const spentLines = (): Spent[] => linesOf(dataPath(NAME)).flatMap((line) => {
  // A power cut can leave half a line.
  try { const s = JSON.parse(line) as Spent; return typeof s.ref === 'string' && Number.isSafeInteger(s.micros) ? [s] : [] } catch { return [] }
})
