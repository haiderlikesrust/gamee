import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { connect, type AddressInfo } from 'node:net'
import type { Duplex } from 'node:stream'
import path from 'node:path'
import { heldBy } from '../src/lib/server/ai/appetite'
import { browserReason } from '../src/lib/server/ai/browser-state'
import { MOST_BYTES, unpack } from '../src/lib/server/ai/parcel'
import { drawsInSoftware, openForOthers } from '../src/lib/server/ai/stage'
import { isKey, kitHash, type LentSays, type TesterSays } from '../src/lib/server/ai/testers'

// Lends browsers to the worker of the site. It takes a build, opens it in a browser of its own on this machine, and lets
// the worker drive that browser through this one address. When the worker hangs up, the browser and the build are gone.
// A build is code that a model wrote for a stranger, so this program knows nothing: no wallet, no database, no AI.

export interface TesterSettings { key: string; places: number; port: number; host?: string; /** For the builds, each in a folder of its own. */ dir: string; log?: (line: string) => void; /** Nobody has come to drive it for so long. */ waitMs?: number; mostMs?: number }
type Opened = Awaited<ReturnType<typeof openForOthers>>
interface Stage { id: string; opened: Opened | null; line: Duplex | null; end: () => Promise<void> }

/** The longest test plays a match to its end, a few times. */
const MOST_MS = 45 * 60_000
const AGAIN_MS = 60_000

export async function startTester({ key, places, port, host = '127.0.0.1', dir, log = () => {}, waitMs = 60_000, mostMs = MOST_MS }: TesterSettings) {
  const stages = new Map<string, Stage>()
  let trouble: string | null = 'It has not been tried yet.', leaving = false, done = 0
  const tryBrowser = async () => { try { await drawsInSoftware(); if (trouble !== null) log('A browser opens here'); trouble = null } catch (e) { const why = browserReason(e); if (why !== trouble) log(`No browser opens here. ${why}`); trouble = why } }
  const again = setInterval(() => { if (trouble !== null && !stages.size) void tryBrowser() }, AGAIN_MS)
  again.unref()

  async function open(parcel: Buffer): Promise<LentSays> {
    const id = randomUUID(), folder = mkdtempSync(path.join(dir, 'build-')), timers: NodeJS.Timeout[] = []
    let ended: Promise<void> | undefined
    const s: Stage = { id, opened: null, line: null, end: () => (ended ??= (async () => {
      timers.forEach(clearTimeout)
      s.line?.destroy()
      await s.opened?.close()
      // On Windows the last file may still be held for a moment.
      rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
      stages.delete(id)
      done++
    })().catch((e: unknown) => { stages.delete(id); log(`A test did not end cleanly. ${(e as Error).message.split('\n')[0]}`) })) }
    stages.set(id, s)
    try {
      s.opened = await openForOthers(folder, unpack(parcel, folder))
      trouble = null
    } catch (e) {
      await s.end()
      // Whether it was the browser or the build shows when the browser is tried alone.
      void tryBrowser()
      throw e
    }
    timers.push(setTimeout(() => { if (!s.line) void s.end() }, waitMs), setTimeout(() => { log('A test took too long and was ended'); void s.end() }, mostMs))
    timers.forEach((t) => t.unref())
    return { id, name: s.opened.name, origin: s.opened.origin, software: s.opened.software }
  }

  const body = (req: IncomingMessage) => new Promise<Buffer>((ok, no) => {
    const parts: Buffer[] = []
    let size = 0
    req.on('data', (b: Buffer) => { if ((size += b.length) > MOST_BYTES) { no(new Error('The build is too large.')); req.destroy() } else parts.push(b) }).on('end', () => ok(Buffer.concat(parts))).on('error', no)
  })

  async function answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x'), [, what, id, more] = url.pathname.split('/')
    const say = (status: number, value: unknown) => void res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value))
    // For whoever keeps this program running. It says nothing that a stranger could use.
    if (req.method === 'GET' && url.pathname === '/health') return say(trouble === null && !leaving ? 200 : 503, { ok: trouble === null && !leaving })
    if (!isKey(req.headers.authorization, key)) return say(401, { error: 'Wrong key' })
    if (req.method === 'GET' && url.pathname === '/about') return say(200, { kit: kitHash(), places: leaving ? 0 : places, trouble } satisfies TesterSays)
    if (req.method === 'POST' && url.pathname === '/stage') {
      if (leaving || stages.size >= places) { req.resume(); return say(409, { error: 'No room' }) }
      const parcel = await body(req)
      if (leaving || stages.size >= places) return say(409, { error: 'No room' })
      return say(200, await open(parcel))
    }
    const s = what === 'stage' && id ? stages.get(id) : undefined
    if (!s) return say(404, { error: 'Not here' })
    if (req.method === 'DELETE' && !more) { await s.end(); return say(200, { ok: true }) }
    if (req.method === 'GET' && more === 'held') return say(200, { mb: await heldBy((url.searchParams.get('pids') ?? '').split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(0, 100)) })
    return say(404, { error: 'Not here' })
  }

  const server = createServer((req, res) => void answer(req, res).catch((e: unknown) => {
    log(`A build could not be opened. ${(e as Error).message.split('\n')[0]}`)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
    res.end((e as Error).message.slice(0, 300))
  }))
  // The words between the worker and the browser go through here as they are.
  server.on('upgrade', (req, line, head) => {
    line.on('error', () => {})
    const s = stages.get(/^\/stage\/([\w-]+)$/.exec(req.url ?? '')?.[1] ?? '')
    if (!isKey(req.headers.authorization, key) || !s?.opened || s.line) return void line.end('HTTP/1.1 404 Not Found\r\nconnection: close\r\n\r\n')
    s.line = line
    const { port: to, path: at } = s.opened, browser = connect(to, '127.0.0.1', () => {
      const say = Object.entries(req.headers).filter(([k]) => k !== 'authorization' && k !== 'host').map(([k, v]) => `${k}: ${String(v)}\r\n`).join('')
      browser.write(`GET ${at} HTTP/1.1\r\nhost: 127.0.0.1:${to}\r\n${say}\r\n`)
      if (head.length) browser.write(head)
      browser.pipe(line)
      line.pipe(browser)
    })
    const over = () => { browser.destroy(); void s.end() }
    if ('setKeepAlive' in line) (line as unknown as { setKeepAlive: (on: boolean, ms: number) => void }).setKeepAlive(true, 15_000)
    if ('setNoDelay' in line) (line as unknown as { setNoDelay: (on: boolean) => void }).setNoDelay(true)
    browser.setNoDelay(true)
    // Whichever side stops first, the other one has nobody to talk to.
    browser.on('error', over).on('end', over).on('close', over)
    line.on('end', over).on('close', over)
  })
  // A build of many MB from another server may need its time.
  server.requestTimeout = 5 * 60_000
  await new Promise<void>((ok, no) => { server.once('error', no); server.listen(port, host, ok) })
  await tryBrowser()

  return {
    port: (server.address() as AddressInfo).port,
    count: () => ({ open: stages.size, done }),
    /** Takes no new test, and waits for those that run. */
    async stop(patienceMs: number) {
      leaving = true
      clearInterval(again)
      const until = Date.now() + patienceMs
      while (stages.size && Date.now() < until) await new Promise((r) => setTimeout(r, 200))
      await Promise.all([...stages.values()].map((s) => s.end()))
      server.closeAllConnections()
      await new Promise((r) => server.close(r))
    },
  }
}
