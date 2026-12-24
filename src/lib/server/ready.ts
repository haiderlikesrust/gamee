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

/** Requests still find their way here for a moment, over connections that are open already. */
const STILL_SERVING = 5000
/** The longest honest request asks a model for up to 30 s. The server has to give us more time than this, see docs/SERVER.md. */
const AT_MOST = 45_000

/**
 * Next stops taking connections the moment it hears SIGTERM. A proxy that sends a request right then gets no answer. So
 * for a few seconds more every request is answered, each on a connection that closes after it, and only then Next stops
 * in its own way: it finishes what is open and leaves. Ctrl+C stops at once, as before.
 */
export function closeGently({ serving = STILL_SERVING, atMost = AT_MOST, exit = process.exit as (code: number) => void } = {}) {
  const next = process.listeners('SIGTERM')
  process.removeAllListeners('SIGTERM')
  process.on('SIGTERM', () => {
    if (holder.__plootClosing) return
    holder.__plootClosing = true
    console.log('[web] Asked to stop. Finishing what is open.')
    subscribe('http.server.request.start', (m) => {
      const { response } = m as { response: ServerResponse }
      if (!response.headersSent) response.setHeader('Connection', 'close')
    })
    setTimeout(() => {
      // Node waits for the next request on a connection that was busy until now. There will not be one.
      subscribe('http.server.response.finish', (m) => setImmediate(() => (m as { server: Server }).server.closeIdleConnections()))
      for (const f of next) f('SIGTERM')
    }, serving)
    setTimeout(() => { console.log('[web] Stopped before every request was answered.'); exit(143) }, atMost).unref()
  })
}
