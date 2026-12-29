import { readFileSync, statSync } from 'node:fs'
import { readdir, readFile, stat } from 'node:fs/promises'
import path from 'node:path'
import { promisify } from 'node:util'
import { gzip as gzipLater } from 'node:zlib'
import { createHash } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'

// Files that never change while the site runs: scripts and styles, the engines, pictures. Three of four questions of a new
// visitor are for one of them. They are kept in memory and packed once, so the program that works out pages never hears of them.

const TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.map': 'application/json; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon', '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.bin': 'application/octet-stream', '.ktx2': 'image/ktx2', '.wasm': 'application/wasm', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg',
}
/** Everything else is packed already. */
const PACKS = new Set(['.js', '.css', '.json', '.map', '.txt', '.svg', '.glb', '.hdr', '.bin', '.wasm'])
const gzip = promisify(gzipLater)

/** Where web/pack.ts puts the packed copies, by the hash of what is in the file. */
export const packedDir = (dist: string) => path.join(dist, 'packed')
export const packedName = (body: Buffer) => createHash('sha256').update(body).digest('base64url').slice(0, 24)

export interface Held { file: string; type: string; packs: boolean; size: number; tag: string; at: string; cache: (query: string) => string; headers: Record<string, string>; name?: string }

const YEAR = 'public, max-age=31536000, immutable'
const open = { 'Access-Control-Allow-Origin': '*', 'Cross-Origin-Resource-Policy': 'cross-origin' }

/** The same rules as in next.config.ts, which counts where the site runs without this front. */
function rules(at: string, tagOf: () => string): Pick<Held, 'cache' | 'headers'> {
  if (at.startsWith('/_next/static/')) return { cache: () => YEAR, headers: {} }
  // A game says which engine it means, see engineTag() in play.ts. Then a browser never has to ask again.
  if (at.startsWith('/engine/')) return { cache: (query) => (query === `?v=${tagOf()}` ? YEAR : 'public, max-age=0'), headers: open }
  if (at.startsWith('/game-assets/')) return { cache: () => 'public, max-age=3600', headers: open }
  if (/^\/brand\/(clips|stars|stage)\//.test(at)) return { cache: () => 'public, max-age=86400, stale-while-revalidate=604800', headers: {} }
  return { cache: () => 'public, max-age=0', headers: {} }
}

/** Some folders of a build have brackets in their name, and browsers write those as %5B. */
const plain = (at: string) => { if (!at.includes('%')) return at; try { return decodeURIComponent(at) } catch { return at } }

export interface Files {
  readonly count: number
  /** False: nobody here knows this file. */
  serve(req: IncomingMessage, res: ServerResponse, at: string, query: string): boolean
}

/** What of a file somebody wants, from "Range". null: all of it. false: nothing that is there. */
export function readRange(header: string | undefined, size: number): { from: number; to: number } | null | false {
  const m = /^bytes=(\d*)-(\d*)$/.exec(header ?? '')
  if (!m || (!m[1] && !m[2])) return null
  const from = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])), to = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1
  return from > to || from >= size ? false : { from, to }
}

/**
 * dist: the folder of the build. most: bytes of file contents that stay in memory. The rest is read when somebody wants it.
 * nosniff and the other headers of a page do not matter for a file, but a browser must never guess what it is.
 */
export async function loadFiles(root: string, dist: string, most = 96 * 2 ** 20): Promise<Files> {
  const known = new Map<string, Held>(), ready = new Map<string, Buffer>(), coming = new Map<string, Promise<Buffer>>()
  let bytes = 0
  const add = async (dir: string, at: string) => {
    for (const e of await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => [])) {
      if (!e.isFile()) continue
      const file = path.join(e.parentPath, e.name), ext = path.extname(e.name).toLowerCase(), type = TYPES[ext]
      // Whatever we do not know the kind of, Next may know better.
      if (!type) continue
      const s = await stat(file), url = at + path.relative(dir, file).replaceAll('\\', '/')
      known.set(url, { file, type, packs: PACKS.has(ext), size: s.size, tag: `"${s.size.toString(16)}-${Math.floor(s.mtimeMs).toString(16)}"`, at: s.mtime.toUTCString(), ...rules(url, () => engineTag(file)) })
    }
  }
  await add(path.join(root, 'public'), '/')
  await add(path.join(dist, 'static'), '/_next/static/')

  /** The one that was used last goes last. */
  const keep = (key: string, body: Buffer) => {
    const had = ready.get(key)
    if (had) { bytes -= had.length; ready.delete(key) }
    for (const [k, b] of ready) { if (bytes + body.length <= most) break; ready.delete(k); bytes -= b.length }
    if (body.length <= most) { ready.set(key, body); bytes += body.length }
  }
  const make = async (h: Held, way: 'br' | 'gzip' | null): Promise<Buffer> => {
    if (!way) return readFile(h.file)
    const body = await readFile(h.file)
    try { return await readFile(path.join(packedDir(dist), `${h.name ??= packedName(body)}.${way === 'br' ? 'br' : 'gz'}`)) } catch { /* Nobody packed this build. */ }
    return way === 'gzip' ? await gzip(body, { level: 6 }) as Buffer : Promise.reject(new Error('not packed'))
  }
  const load = (h: Held, way: 'br' | 'gzip' | null): Promise<Buffer> => {
    const key = `${way ?? ''}:${h.file}`, had = ready.get(key)
    if (had) { ready.delete(key); ready.set(key, had); return Promise.resolve(had) }
    let c = coming.get(key)
    if (!c) coming.set(key, c = make(h, way).then((b) => { keep(key, b); return b }).finally(() => coming.delete(key)))
    return c
  }

  return {
    get count() { return known.size },
    serve(req, res, at, query) {
      const h = known.get(plain(at))
      if (!h || (req.method !== 'GET' && req.method !== 'HEAD')) return false
      const head: Record<string, string | number> = { ...h.headers, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': h.cache(query), ETag: h.tag, 'Last-Modified': h.at, ...(h.packs && { Vary: 'Accept-Encoding' }) }
      const same = req.headers['if-none-match'], since = req.headers['if-modified-since']
      if (same ? same.replace(/W\//g, '').split(/,\s*/).includes(h.tag) : since === h.at) { res.writeHead(304, head).end(); return true }
      const range = h.packs ? null : readRange(req.headers.range, h.size)
      if (range === false) { res.writeHead(416, { ...head, 'Content-Range': `bytes */${h.size}` }).end(); return true }
      const takes = h.packs ? String(req.headers['accept-encoding'] ?? '') : ''
      const send = (body: Buffer, way: 'br' | 'gzip' | null) => {
        const part = range ? body.subarray(range.from, range.to + 1) : body
        res.writeHead(range ? 206 : 200, { ...head, 'Content-Type': h.type, 'Content-Length': part.length, ...(way && { 'Content-Encoding': way }), ...(!h.packs && { 'Accept-Ranges': 'bytes' }), ...(range && { 'Content-Range': `bytes ${range.from}-${range.to}/${h.size}` }) })
        res.end(req.method === 'HEAD' ? undefined : part)
      }
      const gz = async () => { if (/\bgzip\b/.test(takes)) send(await load(h, 'gzip'), 'gzip'); else send(await load(h, null), null) }
      ;(/\bbr\b/.test(takes) ? load(h, 'br').then((b) => send(b, 'br'), gz) : gz())
        .catch((e: unknown) => { console.error(`[web] ${at}`, e); if (!res.headersSent) res.writeHead(500); res.end() })
      return true
    },
  }
}

const tags = new Map<string, { at: number; tag: string }>()
/** What an engine file is called in the address of a game. It changes with what is in it. */
export function engineTag(file: string): string {
  const at = statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0, had = tags.get(file)
  if (had?.at === at) return had.tag
  const tag = at ? createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 12) : 'none'
  tags.set(file, { at, tag })
  return tag
}
