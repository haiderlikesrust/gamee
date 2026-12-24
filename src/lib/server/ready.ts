import { accessSync, constants } from 'node:fs'
import { subscribe } from 'node:diagnostics_channel'
import type { Server, ServerResponse } from 'node:http'
import { get } from './db'
import { dataPath, env } from './env'
import { logError, siteIsLocal } from './http'
import { sessionSecret } from './secret'

// Whether this web server should get visitors, and how it leaves. During an update the next one is already running, and
// nobody may notice that this one goes.

// The start-up file and the pages are bundled one by one, so a variable of this file would exist twice.
const holder = globalThis as unknown as { __plootClosing?: boolean; __plootNotReady?: string }

/** Null when the site can answer. Otherwise one word that anybody may see. The log says more. */
export function notReady(): 'closing' | 'settings' | 'data' | null {
  if (holder.__plootClosing) return 'closing'
  try {
    // A short one can be guessed. Without one, a site with play money makes its own, see secret.ts.
    if (!siteIsLocal() && (env().SESSION_SECRET?.length ?? 32) < 32) return why('settings', new Error('SESSION_SECRET is shorter than 32 characters. On a public address nobody could sign in safely.'))
  } catch (e) { return why('settings', e) }
  try {
    get('SELECT 1 FROM kv LIMIT 1')
    sessionSecret()
    // A full disk is not looked at. Most pages still work then, and starting again does not make room.
    for (const f of [dataPath(), dataPath('ploot.db')]) accessSync(/* turbopackIgnore: true */ f, constants.R_OK | constants.W_OK)
  } catch (e) { return why('data', e) }
  holder.__plootNotReady = undefined
  return null
}

/** Somebody asks every few seconds. The log hears each reason once. */
function why<T extends string>(word: T, e: unknown): T {
  const text = e instanceof Error ? e.message : String(e)
  if (holder.__plootNotReady !== text) logError('health', e)
  holder.__plootNotReady = text
  return word
}

/** Requests still find their way here for a moment, over new connections too. */
const STILL_SERVING = 5000
/** Traefik keeps a connection without work for 90 s and may use it again until the last moment. */
const PROXY_KEEPS = 95_000
/** Then whatever is still open is cut off. The server has to give us more time than this, see docs/SERVER.md. */
const AT_MOST = 110_000

/**
 * Next closes every quiet connection the moment it hears SIGTERM. The proxy may be sending a request on one right then,
 * and a trade or a score that is sent twice could count twice, so the proxy does not try again: the visitor gets an
 * error. So we never close a connection that the proxy may still use. Every answer from now on says that it is the last
 * one on its connection, and Next stops in its own way once no connection is left. On a busy site that takes seconds,
 * on a quiet one until the proxy lets go. Ctrl+C stops at once, as before.
 */
export function closeGently({ serving = STILL_SERVING, proxyKeeps = PROXY_KEEPS, atMost = AT_MOST, exit = process.exit as (code: number) => void } = {}) {
  const next = process.listeners('SIGTERM')
  process.removeAllListeners('SIGTERM')
  const open = new Set<ServerResponse>()
  let server: Server | undefined
  subscribe('http.server.request.start', (m) => {
    const { response, server: s } = m as { response: ServerResponse; server: Server }
    server = s
    open.add(response)
    response.once('close', () => open.delete(response))
    if (holder.__plootClosing) response.setHeader('Connection', 'close')
  })
  process.on('SIGTERM', () => {
    if (holder.__plootClosing) return
    holder.__plootClosing = true
    console.log('[web] Asked to stop. Finishing what is open.')
    for (const r of open) if (!r.headersSent) r.setHeader('Connection', 'close')
    const from = Date.now()
    const look = setInterval(() => {
      const leave = () => { clearInterval(look); for (const f of next) f('SIGTERM') }
      if (Date.now() - from < serving) return
      if (!server || Date.now() - from >= proxyKeeps) return leave()
      server.getConnections((_, n) => { if (!n) leave() })
    }, 100)
    setTimeout(() => { console.log('[web] Stopped before every request was answered.'); exit(143) }, atMost).unref()
  })
}
