import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { manifestSchema, TEMPLATE_IDS, TEMPLATES, type Manifest } from '../../types'
import { addEvent, all, get, run, tx, type GameRow } from '../db'
import { dataPath } from '../env'
import { strictFranchisesIn, themeFor } from './flavor'
import { playtest, type PlaytestReport } from './playtest'
import { ASSET_EXT, bundle, formatViolations, listFiles, readManifest, scanSource } from './policy'
import { withoutWords } from './read/moments'
import { templateDir, templateProblem } from './templates'
import { droppedBy } from './wiring'

// Published versions are never changed. A version folder appears complete or not
// at all, and the database points at it only after it is in place.

const ID = /^[\w-]{1,64}$/
const gameDir = (gameId: string, ...parts: string[]) => {
  if (!ID.test(gameId)) throw new Error('Bad game id')
  return dataPath('games', gameId, ...parts)
}
export const sourceDir = (gameId: string) => gameDir(gameId, 'src')
export const versionDir = (gameId: string, n: number) => gameDir(gameId, `v${n}`)
export const jobDir = (gameId: string, jobId: string) => gameDir(gameId, `job-${jobId}`)
export { templateDir }

/** Windows keeps a folder busy for a moment after a scan or a read, so try again. */
function moveDir(from: string, to: string) {
  for (let i = 0; ; i++) {
    try { return renameSync(from, to) } catch (e) {
      if (i >= 8 || !['EPERM', 'EBUSY', 'EACCES'].includes((e as NodeJS.ErrnoException).code ?? '')) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 40 * (i + 1))
    }
  }
}
export const removeDir = (dir: string) => rmSync(dir, { recursive: true, force: true, maxRetries: 6, retryDelay: 80 })

/** For a launch that never happened. */
export const removeGameFiles = (gameId: string) => removeDir(gameDir(gameId))

/** Copies game files only: code, manifest and images. */
export function copySource(from: string, to: string) {
  removeDir(to)
  mkdirSync(to, { recursive: true })
  for (const f of listFiles(from)) {
    const ext = path.posix.extname(f.path).toLowerCase()
    if (!['.js', '.json', ...ASSET_EXT].includes(ext)) continue
    mkdirSync(path.dirname(path.join(to, f.path)), { recursive: true })
    cpSync(path.join(from, f.path), path.join(to, f.path))
  }
}

/**
 * Points the working copy at a published version. Builds start from the live
 * version's own snapshot, so a failure here is worth a log line, not a failed job.
 */
export function syncSource(gameId: string, n: number) {
  try { replaceSource(gameId, path.join(versionDir(gameId, n), 'src')) } catch (e) {
    console.error(`[versions] ${gameId}: working copy was not refreshed: ${(e as Error).message}`)
  }
}

function replaceSource(gameId: string, from: string) {
  const live = sourceDir(gameId)
  const next = gameDir(gameId, `.src-${nanoid(8)}`)
  const old = gameDir(gameId, `.old-${nanoid(8)}`)
  copySource(from, next)
  if (existsSync(live)) moveDir(live, old)
  moveDir(next, live)
  removeDir(old)
}

/** Identifies the exact contents of a game folder, so a passing playtest can vouch for it. */
export function hashSource(dir: string) {
  const h = createHash('sha256')
  for (const f of listFiles(dir)) h.update(`${f.path}\0${f.bytes}\0`).update(readFileSync(path.join(dir, f.path)))
  return h.digest('hex')
}

/** Scans and bundles src into out, in the layout a published version has. A build must keep what its creator's rules and settings use. */
export async function build(src: string, out: string, gameId: string): Promise<{ manifest: Manifest } | { problems: string }> {
  const violations = await scanSource(src)
  if (violations.length) return { problems: formatViolations(violations) }
  const b = await bundle(src)
  if ('errors' in b) return { problems: formatViolations(b.errors) }
  const m = readManifest(src)
  if ('error' in m) return { problems: m.error }
  const dropped = droppedBy(gameId, m.manifest, b.code)
  if (dropped.length) return { problems: dropped.join('\n') }
  removeDir(out)
  mkdirSync(out, { recursive: true })
  writeFileSync(path.join(out, 'main.js'), b.code)
  writeFileSync(path.join(out, 'main.js.map'), b.map)
  writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(m.manifest, null, 2))
  if (existsSync(path.join(src, 'assets'))) copySource(path.join(src, 'assets'), path.join(out, 'assets'))
  return { manifest: m.manifest }
}

export interface Tested { hash: string; report: PlaytestReport; screenshot: Buffer | null }
export interface PublishInput {
  gameId: string
  /** Folder with the candidate source. */
  src: string
  jobId: string | null
  /** Patch notes for players, in plain language. */
  notes: string
  /** A passing playtest of exactly these files. Without it publish() runs one. */
  tested?: Tested
  /** Only for the launch version, which is an unmodified template that ships already tested. */
  trustedTemplate?: boolean
  /** Runs in the same transaction that makes the version live. */
  onLive?: (n: number) => void
}

/** Scan, bundle, playtest, then make it live. Throws, and changes nothing, if any step fails. */
export async function publish(p: PublishInput): Promise<number> {
  const staging = gameDir(p.gameId, `.tmp-${nanoid(8)}`)
  try {
    // Snapshot first: what gets tested must be what gets published.
    copySource(p.src, path.join(staging, 'src'))
    const hash = hashSource(path.join(staging, 'src'))
    const out = path.join(staging, 'out')
    const built = await build(path.join(staging, 'src'), out, p.gameId)
    if ('problems' in built) throw new Error(`The build breaks the rules for games:\n${built.problems}`)

    let tested = p.tested?.hash === hash && p.tested.report.ok ? p.tested : undefined
    if (!tested && !p.trustedTemplate) {
      const r = await playtest(p.gameId, out)
      if (!r.report.ok) throw new Error(`The playtest failed: ${r.report.reasons.join(' ')}`)
      tested = { hash, ...r }
    }
    if (tested?.screenshot) writeFileSync(path.join(out, 'screenshot.jpg'), tested.screenshot)
    moveDir(path.join(staging, 'src'), path.join(out, 'src'))

    // A folder without a row is left over from a crash. It was never live, so skip its number.
    let n = (get<{ n: number | null }>('SELECT MAX(n) n FROM versions WHERE game_id = ?', p.gameId)?.n ?? 0) + 1
    while (existsSync(versionDir(p.gameId, n))) n++
    moveDir(out, versionDir(p.gameId, n))
    try {
      tx(() => {
        run(`UPDATE versions SET status = 'archived' WHERE game_id = ? AND status = 'live'`, p.gameId)
        run('INSERT INTO versions(game_id, n, job_id, status, notes, playtest, created_at) VALUES(?,?,?,?,?,?,?)',
          p.gameId, n, p.jobId, 'live', p.notes.slice(0, 1000), tested ? JSON.stringify(tested.report) : null, Date.now())
        run('UPDATE games SET version_n = ? WHERE id = ?', n, p.gameId)
        p.onLive?.(n)
      })
    } catch (e) {
      removeDir(versionDir(p.gameId, n))
      throw e
    }
    syncSource(p.gameId, n)
    return n
  } finally {
    removeDir(staging)
  }
}

/** Version 1: the template with this game's name and colours. No AI, and quick enough for a web request. */
export async function publishTemplate(row: GameRow): Promise<number> {
  const existing = get<{ version_n: number | null }>('SELECT version_n FROM games WHERE id = ?', row.id)?.version_n
  if (existing) return existing
  const template = TEMPLATE_IDS.find((t) => t === row.template)
  if (!template) throw new Error(`There is no template "${row.template}".`)
  const problem = templateProblem(template)
  if (problem) throw new Error(`The ${template} template is not ready. ${problem}`)

  const work = gameDir(row.id, `.template-${nanoid(8)}`)
  try {
    copySource(templateDir(template), work)
    const base = readManifest(work)
    if ('error' in base) throw new Error(`The ${template} template is broken. ${base.error}`)
    const manifest = manifestSchema.parse({ ...base.manifest, moments: withoutWords(base.manifest.moments), title: row.name.slice(0, 48), tagline: tagline(row, base.manifest.tagline), theme: themeFor(`${row.name}. ${row.description} ${row.prompt}`, row.id, base.manifest.theme, base.manifest.without) })
    writeFileSync(path.join(work, 'manifest.json'), JSON.stringify(manifest, null, 2))
    const n = await publish({ gameId: row.id, src: work, jobId: null, notes: `First version, ready to play. Built from the ${TEMPLATES[template].name} base in this game's colours.`, trustedTemplate: true })
    addEvent(row.id, 'good', 'published', `Version ${n} is live. It is a playable starting point while the first build gets funded.`)
    return n
  } finally {
    removeDir(work)
  }
}

function tagline(row: GameRow, fallback: string) {
  const first = row.description.split(/(?<=[.!?])\s/)[0]?.trim() ?? ''
  return first.length >= 8 && first.length <= 120 && !strictFranchisesIn(first).length ? first : fallback
}

/**
 * Absolute path of a public file of a published version, or null. Only the
 * bundle, the manifest, the screenshot and images are public. The source snapshot is not.
 */
export function versionFile(gameId: string, n: number, file: string): string | null {
  if (!ID.test(gameId) || !Number.isSafeInteger(n) || n < 1) return null
  const isPublic = ['main.js', 'manifest.json', 'screenshot.jpg'].includes(file)
    || (/^assets\/[\w-][\w./-]*$/.test(file) && !file.includes('..') && ASSET_EXT.includes(path.posix.extname(file).toLowerCase()))
  if (!isPublic) return null
  if (!get('SELECT 1 FROM versions WHERE game_id = ? AND n = ?', gameId, n)) return null
  const root = versionDir(gameId, n)
  const full = path.resolve(root, file)
  return full.startsWith(root + path.sep) && existsSync(full) ? full : null
}

/** Puts the last good version back. Returns its number, or null when there is nothing to go back to. */
export function rollback(gameId: string, reason: string): number | null {
  const back = tx(() => {
    const current = get<{ n: number }>(`SELECT n FROM versions WHERE game_id = ? AND status = 'live'`, gameId)
    const good = all<{ n: number }>(`SELECT n FROM versions WHERE game_id = ? AND status = 'archived' AND n < ? ORDER BY n DESC`, gameId, current?.n ?? Number.MAX_SAFE_INTEGER)
      .find((v) => existsSync(path.join(versionDir(gameId, v.n), 'main.js')))
    if (!current || !good) return null
    run(`UPDATE versions SET status = 'rolled_back' WHERE game_id = ? AND n = ?`, gameId, current.n)
    run(`UPDATE versions SET status = 'live' WHERE game_id = ? AND n = ?`, gameId, good.n)
    run('UPDATE games SET version_n = ? WHERE id = ?', good.n, gameId)
    addEvent(gameId, 'warn', 'rollback', `Version ${current.n} was taken down and version ${good.n} is back. ${reason}`)
    return good.n
  })
  // The next build must start from what players have, not from the version that failed.
  if (back !== null) syncSource(gameId, back)
  return back
}
