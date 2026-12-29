import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { nanoid } from 'nanoid'
import { meetOf } from '../../match'
import { waysOf } from '../../rooms'
import type { Snapshot } from '../../director'
import { manifestSchema, TEMPLATE_IDS, TEMPLATES, type Builder, type Manifest } from '../../types'
import { addEvent, all, get, kvGet, kvSet, run, tx, type GameRow } from '../db'
import { dataPath } from '../env'
import { logError } from '../http'
import { economyOf, settingsOf } from '../lookup'
import { baseHash, baseState } from './base-state'
import { strictFranchisesIn, themeFor } from './flavor'
import { isFull, playtest, type PlaytestReport } from './playtest'
import { PARTS_FILE, partsFileFor } from './parts'
import { kindSaid } from './plan'
import { ASSET_EXT, bundle, formatViolations, listFiles, manifestText, readManifest, scanSource, writeBundle } from './policy'
import { withoutWords } from './read/moments'
import type { SameTest } from './same'
import { templateDir, templateProblem } from './templates'
import { timed } from './times'
import { withoutTester } from './tester'
import { roomsTested, testTogether } from './roomtest'
import { droppedBy } from './wiring'

// Published versions are never changed, but for renew() below. A version folder appears
// complete or not at all, and the database points at it only after it is in place.

const ID = /^[\w-]{1,64}$/
const gameDir = (gameId: string, ...parts: string[]) => {
  if (!ID.test(gameId)) throw new Error('Bad game id')
  return dataPath('games', gameId, ...parts)
}
export const sourceDir = (gameId: string) => gameDir(gameId, 'src')
export const versionDir = (gameId: string, n: number) => gameDir(gameId, `v${n}`)
export const jobDir = (gameId: string, jobId: string) => gameDir(gameId, `job-${jobId}`)
export const tryDir = (gameId: string, id: string) => gameDir(gameId, `try-${id}`)
export { templateDir }

/** Windows keeps a folder busy for a moment after a scan or a read, so try again. */
export function moveDir(from: string, to: string) {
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
    if (f.path.includes('/')) mkdirSync(path.dirname(path.join(to, f.path)), { recursive: true })
    copyFileSync(path.join(from, f.path), path.join(to, f.path))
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

/** A folder as locks see it, and as two versions are compared. */
export function snapshot(dir: string): Snapshot & Pick<Manifest, 'dials'> {
  const m = readManifest(dir)
  if ('error' in m) throw new Error(m.error)
  return { manifest: m.manifest, dials: m.manifest.dials, files: Object.fromEntries(listFiles(dir).map((f) => [f.path, createHash('sha256').update(readFileSync(path.join(dir, f.path))).digest('base64url').slice(0, 22)])) }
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
  writeBundle(out, b)
  writeFileSync(path.join(out, 'manifest.json'), manifestText(m.manifest))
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
  /** A passing playtest of exactly these files, and a full one: with only a quick one publish() throws. Without any it runs one. */
  tested?: Tested
  /** Only for the launch version, a template that ships already tested, with other colours and params it was tested with, playing together included (tests/roomtest.test.ts). */
  trustedTemplate?: boolean
  /** What is known about that template from the check of the starting games. */
  again?: SameTest
  /** Only on top of this version. When another one is live by then, nothing happens and this throws. */
  base?: number
  /** Who made it, and what it cost with everything that was sent back before. */
  maker?: Builder | 'creator' | null
  cost?: () => number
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
      const r = await playtest(p.gameId, out, { twice: true })
      if (!r.report.ok) throw new Error(`The playtest failed: ${r.report.reasons.join(' ')}`)
      tested = { hash, ...r }
    }
    // Coins are paid for runs that come out the same twice. Whoever calls this with a quick test has made a mistake.
    if (tested && !isFull(tested.report)) throw new Error('This version was only tested quickly. Nobody has looked whether a run comes out the same twice, so it does not go live.')
    // Whether it can be played together decides only that. Alone it goes live in any case. It takes minutes, so where nobody plays
    // together it is tested after that, by testRoomsNext(). And when other new coins wait for their first version it comes after
    // those too: until then people go on playing together as in the version before, unless this one has other ways to do it.
    const open = tested !== undefined && tested.report.rooms === undefined && playsTogether(p.gameId), after = open && firstsWait(p.gameId) && sameWays(p.gameId, built.manifest)
    if (open && !after) tested!.report.rooms = await timed('rooms', () => testTogether(p.gameId, out))
    const rooms = p.trustedTemplate ? (built.manifest.rooms.length ? 'works' : null) : after ? 'works' : roomsTested(tested?.report.rooms)
    if (tested?.screenshot) writeFileSync(path.join(out, 'screenshot.jpg'), tested.screenshot)
    moveDir(path.join(staging, 'src'), path.join(out, 'src'))

    // A folder without a row is left over from a crash. It was never live, so skip its number.
    let n = (get<{ n: number | null }>('SELECT MAX(n) n FROM versions WHERE game_id = ?', p.gameId)?.n ?? 0) + 1
    while (existsSync(versionDir(p.gameId, n))) n++
    moveDir(out, versionDir(p.gameId, n))
    try {
      tx(() => {
        if (p.base !== undefined && get<{ n: number }>('SELECT version_n n FROM games WHERE id = ?', p.gameId)?.n !== p.base) throw new Error('Another version is live now')
        run(`UPDATE versions SET status = 'archived' WHERE game_id = ? AND status = 'live'`, p.gameId)
        run('INSERT INTO versions(game_id, n, job_id, status, notes, playtest, rooms, created_at, maker, cost) VALUES(?,?,?,?,?,?,?,?,?,?)',
          p.gameId, n, p.jobId, 'live', p.notes.slice(0, 1000), tested ? JSON.stringify(tested.report) : p.again ? JSON.stringify({ again: p.again }) : null, rooms, Date.now(), p.maker ?? null, p.cost?.() ?? null)
        run('UPDATE games SET version_n = ? WHERE id = ?', n, p.gameId)
        if (after) {
          testAgain([`${p.gameId}/${n}`])
          addEvent(p.gameId, 'info', 'progress', 'Many new games wait for their test right now. So matches in this version are tested a little later, and until then they go on as before.', p.jobId)
        }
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

/** Whether its creator lets people play it together. */
export function playsTogether(gameId: string): boolean {
  const row = get<GameRow>('SELECT * FROM games WHERE id = ?', gameId), way = row && settingsOf(row).together?.way
  return way !== undefined && way !== 'alone'
}

/** Whether the AI has the first version of another new coin in its hands, or will have. */
const firstsWait = (gameId: string) => get(`SELECT 1 FROM jobs WHERE milestone = 'playable' AND status IN ('queued','running') AND game_id <> ? LIMIT 1`, gameId) !== undefined
/** Whether the live version was tested, works, and says the same about matches. */
function sameWays(gameId: string, next: Manifest): boolean {
  const live = get<{ n: number; rooms: string | null }>(`SELECT v.n, v.rooms FROM versions v JOIN games g ON g.id = v.game_id AND g.version_n = v.n WHERE g.id = ?`, gameId)
  if (live?.rooms !== 'works') return false
  const m = readManifest(versionDir(gameId, live.n)), said = (x: Manifest) => JSON.stringify([x.rooms, x.match])
  return 'manifest' in m && said(m.manifest) === said(next)
}
/** Versions whose matches go on until testRoomsNext() has tested them, each as game/version. */
export const AGAIN = 'rooms.again'
export const testAgain = (keys: string[]) => kvSet(AGAIN, [...new Set([...(kvGet<string[]>(AGAIN) ?? []), ...keys])])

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
    const alone = matchAlone(row, base.manifest)
    const manifest = manifestSchema.parse({ ...base.manifest, moments: withoutWords(base.manifest.moments), title: row.name.slice(0, 48), tagline: tagline(row, alone?.line ?? base.manifest.tagline), ...(alone && { params: { ...base.manifest.params, aloneMatch: alone.param } }), theme: themeFor(`${row.name}. ${row.description} ${row.prompt}`, row.id, base.manifest.theme, base.manifest.without) })
    writeFileSync(path.join(work, 'manifest.json'), manifestText(manifest))
    // Which parts it is made of and what nobody may change. Without it a game goes on as games did before there were parts.
    const parts = partsFileFor(template)
    if (parts) writeFileSync(path.join(work, PARTS_FILE), parts)
    const tried = baseState(template)
    const n = await publish({ gameId: row.id, src: work, jobId: null, notes: `The starting game, ready to play. Built from the ${TEMPLATES[template].name} base in this game's colours.`, trustedTemplate: true, again: tried?.hash === baseHash(templateDir(template), base.manifest.look) ? tried.again : undefined })
    addEvent(row.id, 'good', 'published', `Version ${n} is live. It is a playable starting point while the first build gets funded.`)
    return n
  } finally {
    removeDir(work)
  }
}

/**
 * "A pvp game where the last one to survive wins", and nobody else is here yet: then the run alone is that match too, against
 * computers. Only when matches are all the creator wants, and no rule pays for something that happens in the other game alone.
 * "A battle royale" says the same about the game for one player.
 */
function matchAlone(row: GameRow, { params, rooms, match }: Manifest): { param: number; line: string } | null {
  const settings = settingsOf(row), { together } = settings, first = meetOf(settings, { rooms, match }, 'works').ways[0], said = kindSaid(row.prompt), royale = said.clear && said.template === 'royale' && together?.way !== 'team'
  const way = together?.way === 'versus' ? first && waysOf({ way: 'versus', as: first.as ?? 'race' }, rooms, 'works').ways[0] : royale ? waysOf({ way: 'versus', as: 'last' }, rooms, 'works').ways[0] : undefined
  if (params.aloneMatch !== 0 || !way?.bots || (way.as !== 'last' && way.as !== 'fight') || economyOf(row).rules.some((r) => r.when.on === 'moment')) return null
  // A match he has shaped is said as he has shaped it.
  return { param: way.as === 'last' ? 1 : 2, line: settings.match && first && first.line.length <= 120 ? first.line : way.line }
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

// ---- Versions from before -------------------------------------------------------------
// They had the test player in main.js, where everybody could read it and let it play. Their main.js becomes test.js and
// players get one without it, made from that same file and not from the source, so nothing else in the game changes.

const RENEWED = 'renewed.json', HALF = '.renewing'
const EMPTY_MAP = JSON.stringify({ version: 3, sources: [], names: [], mappings: '' })
/** When a version from before got a main.js without the test player. Null: it was built that way. */
export function renewedAt(gameId: string, n: number): number | null {
  const file = path.join(versionDir(gameId, n), RENEWED)
  return existsSync(/* turbopackIgnore: true */ file) ? (JSON.parse(readFileSync(/* turbopackIgnore: true */ file, 'utf8')) as { at: number }).at : null
}
const going = new Map<string, Promise<boolean>>()
/** Makes sure that players of this version get no test player. The site calls it before it gives a file away, and the worker for all of them. True when there was something to do. */
export async function renew(gameId: string, n: number): Promise<boolean> {
  const dir = versionDir(gameId, n), at = (name: string) => path.join(dir, name), has = (name: string) => existsSync(/* turbopackIgnore: true */ at(name))
  if ((has('test.js') && !has(HALF)) || !has('main.js')) return false
  const known = going.get(dir)
  if (known) return known
  const work = split(gameId, n, at, has).finally(() => going.delete(dir))
  going.set(dir, work)
  return work
}
/** The site and the worker can both be here, or one of them stopped half way. In every order the same two files come out. */
async function split(gameId: string, n: number, at: (name: string) => string, has: (name: string) => boolean): Promise<boolean> {
  const text = (name: string) => readFileSync(/* turbopackIgnore: true */ at(name), 'utf8')
  // Nobody ever sees half a file.
  const put = (name: string, s: string) => { const t = at(`.${name}-${nanoid(6)}`); writeFileSync(t, s); renameSync(t, at(name)) }
  writeFileSync(at(HALF), '')
  // First the file that may be replaced and then whether it was.
  let map = has('main.js.map') ? text('main.js.map') : EMPTY_MAP, code = text('main.js')
  if (has('test.js')) { code = text('test.js'); map = has('test.js.map') ? text('test.js.map') : EMPTY_MAP } else { put('test.js.map', map); put('test.js', code) }
  const players = await withoutTester(code, map)
  if (players.left.length) logError(`renew ${gameId} v${n}`, `Something of the test player is still in the file for players: ${players.left.slice(0, 3).map((l) => `${l.file}:${l.line ?? '?'}`).join(', ')}`)
  if (!has(RENEWED)) put(RENEWED, JSON.stringify({ at: Date.now() }))
  put('main.js.map', players.map)
  put('main.js', players.code)
  rmSync(at(HALF), { force: true })
  // It is another file now, so the worker tests it once more.
  run('DELETE FROM fair_versions WHERE game_id = ? AND n = ?', gameId, n)
  return true
}
/** All versions that somebody can still open or that can come back. For the worker, once when it starts. */
export async function renewVersions(signal?: AbortSignal): Promise<string | void> {
  let done = 0
  for (const v of all<{ game_id: string; n: number }>(`SELECT game_id, n FROM versions WHERE status <> 'rejected' ORDER BY status = 'live' DESC, created_at DESC`)) {
    if (signal?.aborted) return
    try { if (await renew(v.game_id, v.n)) done++ } catch (e) { logError(`renew ${v.game_id} v${v.n}`, e) }
  }
  if (done) return `${done} versions from before got a file for players without the test player`
}
/** The file a visit was played with. Tapes from before a version was renewed belong to the file it had then. */
export const mainOf = (v: { game_id: string; version_n: number; started_at: number }): 'main.js' | 'test.js' => (v.started_at < (renewedAt(v.game_id, v.version_n) ?? 0) ? 'test.js' : 'main.js')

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
