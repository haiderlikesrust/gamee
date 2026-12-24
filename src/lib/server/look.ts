import { existsSync } from 'node:fs'
import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { TEMPLATES, type TemplateId } from '../types'
import { ASSET_EXT, readManifest } from './ai/policy'
import { openTicket } from './ai/tryouts'
import { HttpError } from './http'
import { gameById } from './lookup'
import { gameHeaders, gameHtml, hasEngine, newNonce, SEGMENT, TYPES } from './play'

// A finished version that players do not have yet, in the same closed frame as every game. Nothing on this way opens a
// session, so there is nothing that a score, a coin, a rule or a bug report could belong to.

const missing = () => new HttpError(404, 'not_found', 'This version is not waiting any more, or this address is too old. Load the page again.')

export async function serveLook(origin: string, ticket: string, parts: string[], dest?: string | null): Promise<Response> {
  const open = openTicket(ticket)
  if (!open || parts.length < 1 || parts.length > 6 || !parts.every((p) => SEGMENT.test(p) && !p.includes('..') && !p.endsWith('.'))) throw missing()
  const file = parts.join('/'), g = gameById(open.t.game_id)!
  if (file === 'index.html') {
    // It is for the frame in the studio and never a page of its own.
    if (dest === 'document') return new Response(null, { status: 302, headers: { Location: `${origin}/`, 'Cache-Control': 'no-store', Vary: 'Sec-Fetch-Dest' } })
    const m = readManifest(open.dir), nonce = newNonce(), look = 'manifest' in m ? m.manifest.look : 'soft'
    const html = gameHtml(origin, g.name || TEMPLATES[g.template as TemplateId].name, 'manifest' in m ? m.manifest.theme.fog : '#121419', nonce, look, hasEngine(look), open.t.base_n, `${origin}/`)
    return new Response(html, { headers: { ...gameHeaders(origin, nonce), 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', Vary: 'Sec-Fetch-Dest' } })
  }
  const ext = path.extname(file).toLowerCase()
  if (!['main.js', 'manifest.json', 'screenshot.jpg'].includes(file) && !(parts[0] === 'assets' && ASSET_EXT.includes(ext))) throw missing()
  const at = path.join(open.dir, file)
  if (!TYPES[ext] || !existsSync(/* turbopackIgnore: true */ at)) throw missing()
  // realpath resolves links, so nothing outside the folder is ever read.
  const [root, real] = await Promise.all([realpath(/* turbopackIgnore: true */ open.dir), realpath(/* turbopackIgnore: true */ at)])
  if (!real.startsWith(root + path.sep) || !(await stat(/* turbopackIgnore: true */ real)).isFile()) throw missing()
  // A repair can be carried in at any time, so nobody keeps these files.
  return new Response(new Uint8Array(await readFile(/* turbopackIgnore: true */ real)), { headers: { ...gameHeaders(origin), 'Content-Type': TYPES[ext]!, 'Cache-Control': 'private, no-store' } })
}
