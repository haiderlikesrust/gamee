import { statSync } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import path from 'node:path'
import { suggestedRules, type TryGame } from '../try'
import { BUILD_DIGITS, buildNumber, tryRoomGame } from '../try-rooms'
import { ENGINE_FILES, TEMPLATES, type Manifest, type TemplateId } from '../types'
import { shopFromWords, suggested } from './ai/plan-economy'
import { ASSET_EXT, bundle, formatViolations, listFiles, readManifest } from './ai/policy'
import { templateDir } from './ai/templates'
import { hashSource } from './ai/versions'
import { lookQuickly, tryAround } from './here'
import { HttpError, logError } from './http'
import { gameHeaders, gameHtml, hasEngine, newNonce, SEGMENT, TYPES } from './play'
import { starterOf } from './starters'
import { tryWays, wayLine } from './try-ways'

// A base game, played straight from its folder in games/templates: no coin, no version and no row in the database.
// It runs in the same frame, with the same page and the same headers as every other game, which is why its files are
// below /api/play. Their address has a hash of the folder in it, so a browser and a CDN can keep them for good.

interface Build { hash: string; manifest: Manifest; code: string }

/** The newest build of each kind, and what its folder looked like then. */
const builds = new Map<TemplateId, { looks: string; build: Promise<Build> }>()

async function make(kind: TemplateId): Promise<Build> {
  const dir = templateDir(kind)
  const read = readManifest(dir), hash = hashSource(dir).slice(0, BUILD_DIGITS)
  if ('error' in read) throw new Error(read.error)
  // The same scan and bundler as for a game an AI has written.
  const b = await bundle(dir)
  if ('errors' in b) throw new Error(formatViolations(b.errors))
  return { hash, manifest: read.manifest, code: b.code }
}

/** How long a build that failed counts, so that a broken folder on a busy day is not built once for every visitor. */
const RETRY_MS = 15_000

/** Made once for everybody, and again when a file in the folder changes. */
export function baseGame(kind: TemplateId): Promise<Build> {
  const dir = templateDir(kind)
  const looks = listFiles(dir).map((f) => `${f.path}:${f.bytes}:${statSync(/* turbopackIgnore: true */ path.join(dir, f.path)).mtimeMs}`).join()
  const kept = builds.get(kind)
  if (kept?.looks === looks) return kept.build
  const build = make(kind)
  builds.set(kind, { looks, build })
  build.catch(() => { setTimeout(() => { if (builds.get(kind)?.build === build) builds.delete(kind) }, RETRY_MS).unref() })
  return build
}

const missing = () => new HttpError(404, 'not_found', 'There is no such file in this game.')
const frameUrl = (kind: TemplateId, hash: string) => `/api/play/try/${kind}/${hash}/index.html`

/** room: the frame of a match with others. */
export async function serveTry(origin: string, kind: string, hash: string, parts: string[], room = false): Promise<Response> {
  const id = starterOf(kind)?.id
  if (!id || !parts.every((p) => SEGMENT.test(p) && !p.includes('..') && !p.endsWith('.'))) throw missing()
  const build = await baseGame(id).catch((e: unknown) => {
    logError(`base game ${id}`, e)
    throw new HttpError(503, 'not_ready', 'This game cannot be opened right now. Try again in a few minutes.')
  })
  const file = parts.join('/')
  const send = (body: BodyInit, type: string, nonce?: string) => new Response(body, {
    headers: { ...gameHeaders(origin, nonce), 'Content-Type': type, 'Cache-Control': nonce ? 'no-store' : 'public, max-age=31536000, immutable' },
  })
  if (hash !== build.hash) {
    // Somebody opened the page just before the game was updated. Only the page may move on: a file under an old
    // address would be kept for good with the wrong content. In a room everybody has the same version, so nobody is
    // sent to another one there: his page says that he comes in with the next match.
    if (!room && file === 'index.html') return new Response(null, { status: 307, headers: { ...gameHeaders(origin), Location: origin + frameUrl(id, build.hash), 'Cache-Control': 'no-store' } })
    throw missing()
  }
  if (file === 'index.html') {
    const nonce = newNonce(), { look, theme } = build.manifest, has = hasEngine(look)
    if (!has) logError(`try ${id}`, `public/engine/v1/${ENGINE_FILES[look]} is missing. Run "npm run engine".`)
    return send(gameHtml(origin, TEMPLATES[id].name, theme.fog, nonce, look, has), 'text/html; charset=utf-8', nonce)
  }
  if (file === 'main.js') return send(build.code, TYPES['.js']!)
  const type = TYPES[path.extname(file).toLowerCase()]
  if (parts[0] !== 'assets' || !type || !ASSET_EXT.includes(path.extname(file).toLowerCase())) throw missing()
  try {
    // realpath resolves links, so nothing outside the folder is ever read.
    const [root, real] = await Promise.all([realpath(/* turbopackIgnore: true */ templateDir(id)), realpath(/* turbopackIgnore: true */ path.join(templateDir(id), file))])
    if (!real.startsWith(root + path.sep)) throw missing()
    return send(new Uint8Array(await readFile(/* turbopackIgnore: true */ real)), type)
  } catch {
    throw missing()
  }
}

/** Everything /try/<kind> needs, or null when there is no such game. */
export async function tryGame(kind: string): Promise<TryGame | null> {
  const starter = starterOf(kind)
  if (!starter) return null
  const { hash, manifest } = await baseGame(starter.id)
  // What we would suggest to a creator for this kind of game. Nobody pays for it here.
  const { items, tiers } = shopFromWords(starter.name, starter.id)
  // Waits for the rooms program for less than half a second, and only when nobody has asked it lately.
  await lookQuickly()
  const around = tryAround(tryRoomGame(starter.id)), together = around && around !== 'old' ? tryWays(starter.id, manifest)?.ways ?? null : null
  return {
    ...starter, src: frameUrl(starter.id, hash), behind: manifest.theme.fog, items, tiers, moments: manifest.moments,
    version: buildNumber(hash), together, meet: together && wayLine(together, manifest.rooms),
    rules: suggestedRules(suggested(items, tiers, manifest.moments, manifest).rules, manifest.moments),
  }
}
