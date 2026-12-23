import { readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { TEMPLATE_IDS, type TemplateId } from '../../types'
import { GENRES } from './genres'
import { readManifest } from './policy'

// Which templates can start a game right now, and which one stands in for another.

export const templateDir = (id: TemplateId) => path.resolve(process.cwd(), 'games', 'templates', id)

const IMPORT = /\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g
const changedAt = (dir: string, file: string) => statSync(path.join(dir, file), { throwIfNoEntry: false })?.mtimeMs
/** Every file of the folders that were complete, with the time it last changed. */
const complete = new Map<string, Map<string, number | undefined>>()

/**
 * Why a template cannot start a game, or null when it can. Folders are written
 * file by file while the site runs, and a coin launched on half of one has no
 * game and cannot be taken back.
 */
export function templateProblem(id: TemplateId): string | null {
  const dir = templateDir(id)
  const known = complete.get(dir)
  if (known && [...known].every(([file, at]) => changedAt(dir, file) === at)) return null
  complete.delete(dir)
  const seen = new Map<string, number | undefined>()
  // The builder cannot work without TEMPLATE.md. The set also visits the imports that are added on the way.
  const files = new Set(['main.js', 'manifest.json', 'TEMPLATE.md'])
  for (const file of files) {
    seen.set(file, changedAt(dir, file))
    let text = ''
    try { text = readFileSync(path.join(dir, file), 'utf8') } catch { /* the same as empty */ }
    if (!text.trim()) return `${file} is missing.`
    if (file.endsWith('.js')) for (const [, to] of text.matchAll(IMPORT)) files.add(path.posix.join(path.posix.dirname(file), to!))
  }
  const read = readManifest(dir)
  if ('error' in read) return read.error
  if (read.manifest.template !== id) return `manifest.json belongs to the ${read.manifest.template} template.`
  complete.set(dir, seen)
  return null
}

/** Templates a game can start from right now. Asked every time, so a new one counts without a restart. */
export const templatesOnDisk = () => TEMPLATE_IDS.filter((id) => templateProblem(id) === null)

/** The template itself when it exists, otherwise its nearest neighbour that does, or a neighbour of a neighbour. */
export function nearestOf(want: TemplateId, ready: readonly TemplateId[]): TemplateId | undefined {
  const seen = new Set([want])
  // A set also visits what is added while it is walked, which makes this a breadth first search.
  for (const id of seen) {
    if (ready.includes(id)) return id
    for (const n of GENRES[id].near) seen.add(n)
  }
  return ready[0]
}
