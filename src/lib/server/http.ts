import { isIPv6 } from 'node:net'
import type { z } from 'zod'
import { TIME_HEADER } from '../clock'
import { env } from './env'

/** An error whose message was written for the person using the site. Anything else is logged and hidden. */
export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly headers?: Record<string, string>) {
    super(message)
    this.name = 'HttpError'
  }
}

export function fail(status: number, code: string, message: string): never {
  throw new HttpError(status, code, message)
}

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}) {
  return Response.json(data, { status: init.status ?? 200, headers: { 'Cache-Control': 'no-store', [TIME_HEADER]: String(Date.now()), ...init.headers } })
}

/** RPC and API errors can carry a keyed URL. Keep only its host. */
export const redact = (text: string) => text.replace(/\b(https?|wss?):\/\/([^\s/?#'"@]+@)?([^\s/?#'"]+)[^\s'"]*/gi, '$1://$3')

export function logError(where: string, e: unknown) {
  const text = e instanceof Error ? e.stack || e.message : String(e)
  console.error(`[${where}] ${redact(text).slice(0, 2000)}`)
}

// ---- Input ----------------------------------------------------------------

/** Reads a body without ever holding more than `max` bytes of it. */
export async function readBody(req: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  const tooBig = () => new HttpError(413, 'too_large', `That is too large. The limit is ${max >= 1 << 20 ? `${Math.floor(max / (1 << 20))} MB` : `${Math.floor(max / 1024)} KB`}.`)
  if (Number(req.headers.get('content-length') ?? 0) > max) throw tooBig()
  const chunks: Uint8Array[] = []
  let size = 0
  if (req.body) {
    const reader = req.body.getReader()
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > max) {
        await reader.cancel().catch(() => {})
        throw tooBig()
      }
      chunks.push(value)
    }
  }
  const out = new Uint8Array(size)
  let at = 0
  for (const c of chunks) { out.set(c, at); at += c.byteLength }
  return out
}

/** The first problem as one sentence. Messages written in types.ts are already sentences. */
export function issueText(error: z.ZodError): string {
  const issue = error.issues[0]
  if (!issue) return 'Something in that request is not valid.'
  const where = issue.path.map((p) => (typeof p === 'number' ? `#${p + 1}` : String(p))).join(' ')
  const text = where && issue.code !== 'custom' ? `Check ${where}: ${issue.message.charAt(0).toLowerCase()}${issue.message.slice(1)}` : issue.message
  return /[.!?]$/.test(text) ? text : `${text}.`
}

export function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input)
  if (!r.success) throw new HttpError(400, 'invalid', issueText(r.error))
  return r.data
}

export async function readJson(req: Request, max = 64 * 1024): Promise<unknown> {
  const bytes = await readBody(req, max)
  try {
    return JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new HttpError(400, 'invalid_json', 'That request was not valid JSON.')
  }
}

// ---- Who is asking --------------------------------------------------------

const isLocal = (hostname: string) => hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]' || hostname.endsWith('.localhost')

const siteUrl = () => new URL(env().SITE_URL)

/** True when the site is only reachable from this machine. */
export const siteIsLocal = () => isLocal(siteUrl().hostname)

/**
 * The public origin. Demo mode also answers on any local port, so several dev
 * servers can run side by side without each needing its own SITE_URL.
 */
export function siteOrigin(req?: Request): string {
  const host = req?.headers.get('host')
  if (host && env().CHAIN_MODE === 'demo') {
    const url = URL.parse(`http://${host}`)
    if (url && isLocal(url.hostname)) return url.origin
  }
  return siteUrl().origin
}

/** Cross-site request forgery guard. Browsers always send Origin on requests that change something. */
export function checkOrigin(req: Request) {
  const origin = req.headers.get('origin')
  if (origin === siteUrl().origin) return
  const url = origin ? URL.parse(origin) : null
  if (url && env().CHAIN_MODE === 'demo' && isLocal(url.hostname)) return
  throw new HttpError(403, 'bad_origin', `Open Coinop at ${siteUrl().origin} and try again from there.`)
}

/**
 * The address the nearest proxy saw. Earlier entries in the header are whatever
 * the client typed. Without a proxy in front the whole header can be forged, so
 * anything that costs money also has a site-wide limit.
 */
export function clientIp(req: Request): string {
  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',').at(-1)?.trim().replace(/^::ffff:/i, '') ?? ''
  if (!isIPv6(ip)) return ip.slice(0, 45) || 'unknown'
  // One home connection owns a whole /64, so count it as one address.
  const [head = '', tail] = ip.split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right]
  return `${full.slice(0, 4).join(':')}::/64`
}
