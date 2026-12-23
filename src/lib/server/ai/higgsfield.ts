import { randomUUID } from 'node:crypto'
import { env } from '../env'
import { BudgetError, holdRoom, reportCharge, siteRoom, StoppedError, type ChatInput } from './openrouter'

// Higgsfield client for one thing: a picture from a prompt, and from another picture when there is one. A request is priced
// before it is sent, sent under one idempotency key however often that takes,
// and charged once: when it completed, or when nobody can tell whether it did.

const MODEL = 'meta/muse-image-2.0/text-to-image'
/** The same model at the same price, with a picture to go by. */
const EDIT = 'meta/muse-image-2.0/edit'
/** The listed price is one cent. A price far above that is a mistake somewhere, not a picture worth buying. */
const MAX_PRICE_USD = 0.2
const DEADLINE_MS = 180_000
const REQUEST_MS = 30_000
const DOWNLOAD_MS = 60_000
const MAX_BYTES = 25 * 1024 * 1024
const SUBMIT_TRIES = 4

let base = 'https://api.higgsfield.ai'
let timeScale = 1
/** Tests only: points the client at a fake server and shortens every wait. */
export function useFakeHiggsfield(url: string, scale = 0.01) {
  if (!process.env.VITEST) throw new Error('useFakeHiggsfield is only for tests')
  base = url
  timeScale = scale
}

/** Higgsfield cannot make pictures right now. The message is for the operator. */
export class HiggsfieldError extends Error { override name = 'HiggsfieldError' }
/** A safety filter said no. Asking another provider for the same picture would only walk around it. */
export class ImageRefused extends Error { override name = 'ImageRefused' }

export interface HiggsfieldInput {
  /** Asked for once it is known whether the reference goes along. */
  prompt: (hasReference: boolean) => string
  /** A JPEG to go by. */
  reference?: Buffer
  aspect: '1:1' | '16:9'
  budgetUsd: () => number
  onCharge: ChatInput['onCharge']
  signal?: AbortSignal
}

const pause = (ms: number, signal?: AbortSignal) => new Promise<void>((resolve, reject) => {
  if (signal?.aborted) return reject(new StoppedError('Stopped'))
  const stop = () => { clearTimeout(t); reject(new StoppedError('Stopped')) }
  const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve() }, ms * timeScale)
  signal?.addEventListener('abort', stop, { once: true })
})
const jitter = () => Math.random() * 500

// ---- Requests -----------------------------------------------------------------

/** Status 0 is no answer at all. `sent` is false when the request certainly never got there. */
interface Answer { status: number; body: Record<string, unknown>; retryAfterMs: number; sent: boolean }

const NEVER_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'UND_ERR_CONNECT_TIMEOUT', 'EHOSTUNREACH', 'ENETUNREACH'])

async function call(url: string, o: { body?: unknown; key?: string; signal?: AbortSignal } = {}): Promise<Answer> {
  const { HIGGSFIELD_KEY_ID: id, HIGGSFIELD_KEY_SECRET: secret } = env()
  if (!id || !secret) throw new HiggsfieldError('Higgsfield has no key. Set HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET in .env.local and restart.')
  // The key goes to Higgsfield and nowhere else, whatever address an answer contains.
  if (new URL(url).origin !== new URL(base).origin) throw new HiggsfieldError('Higgsfield sent an address that is not its own, so it was not used.')
  try {
    const res = await fetch(url, {
      method: o.body ? 'POST' : 'GET', redirect: 'error',
      headers: { Authorization: `Key ${id}:${secret}`, ...(o.body ? { 'Content-Type': 'application/json' } : {}), ...(o.key ? { 'Idempotency-Key': o.key } : {}) },
      body: o.body ? JSON.stringify(o.body) : undefined,
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_MS), ...(o.signal ? [o.signal] : [])]),
    })
    const body: unknown = await res.json().catch(() => null)
    const after = Number(res.headers.get('retry-after'))
    return { status: res.status, body: typeof body === 'object' && body !== null ? body as Record<string, unknown> : {}, retryAfterMs: after > 0 ? after * 1000 : 5000, sent: true }
  } catch (e) {
    return { status: 0, body: {}, retryAfterMs: 0, sent: !NEVER_SENT.has(((e as Error).cause as { code?: string } | undefined)?.code ?? '') }
  }
}

/** What an answer that will not change by asking again means for the operator. */
function problem(status: number): HiggsfieldError {
  if (status === 401) return new HiggsfieldError('Higgsfield did not accept the key. Check HIGGSFIELD_KEY_ID and HIGGSFIELD_KEY_SECRET.')
  if (status === 403) return new HiggsfieldError('Higgsfield refused to charge: the balance is empty, or the key is disabled or expired. Check console.higgsfield.ai.')
  if (status === 429) return new HiggsfieldError('Higgsfield has too many pictures waiting on this account.')
  if (status === 0) return new HiggsfieldError('Higgsfield could not be reached.')
  if (status < 300) return new HiggsfieldError('Higgsfield answered without a request id.')
  if (status === 400 || status === 422) return new HiggsfieldError(`Higgsfield did not accept the request (status ${status}).`)
  return new HiggsfieldError(`The Higgsfield picture model is not available (status ${status}).`)
}

// ---- One picture ----------------------------------------------------------------

/** Returns the picture file as Higgsfield made it. Not decoded yet, so treat it as untrusted. */
export async function higgsfieldImage(input: HiggsfieldInput): Promise<Buffer> {
  const { signal } = input
  const until = Date.now() + DEADLINE_MS * timeScale
  const seen = input.reference ? await upload(input.reference, signal) : null
  const model = seen ? EDIT : MODEL
  const body = { prompt: input.prompt(seen !== null), ...(seen ? { image_urls: [seen] } : {}), resolution: '1k', aspect_ratio: input.aspect }

  const price = await estimate(model, body, signal)
  if (price > MAX_PRICE_USD) throw new HiggsfieldError(`Higgsfield asks $${price.toFixed(2)} for one picture. That is far above the listed price, so it was not bought.`)
  const release = Math.min(input.budgetUsd(), siteRoom().free) < price ? null : holdRoom(price)
  if (!release) throw new BudgetError('Not enough budget left for a picture')

  // Made before the first try, so every repeat asks for the same picture.
  const order: Order = { key: randomUUID(), ref: '', open: false }
  try {
    const url = await finished(await submit(model, body, order, until, signal), order, until, signal)
    reportCharge(input.onCharge, order.ref, price, 'quoted')
    return await download(url, signal)
  } catch (e) {
    // It may still be made and billed, and nobody will be there to see it.
    if (order.open) reportCharge(input.onCharge, order.ref || order.key, price, 'unknown')
    if (signal?.aborted) throw new StoppedError('Stopped')
    throw e
  } finally {
    release()
  }
}

/** open: Higgsfield may have accepted this order and it has not ended yet. */
interface Order { key: string; ref: string; open: boolean }

/** Higgsfield only takes addresses, so the picture goes into its own store first. Null when that does not work: then the words have to do. */
async function upload(picture: Buffer, signal?: AbortSignal): Promise<string | null> {
  const a = await call(`${base}/files/generate-upload-url`, { body: { content_type: 'image/jpeg' }, signal })
  if (signal?.aborted) throw new StoppedError('Stopped')
  const { upload_url: to, public_url: at, upload_headers: more } = a.body
  if (a.status !== 200 || typeof to !== 'string' || typeof at !== 'string' || !safe(to) || !safe(at)) return null
  try {
    // Without the key: the store is somebody else's, and the address itself is the permission.
    const res = await fetch(to, {
      method: 'PUT', redirect: 'error', body: new Uint8Array(picture), headers: { 'Content-Type': 'image/jpeg', ...(more as Record<string, string> | undefined) },
      signal: AbortSignal.any([AbortSignal.timeout(REQUEST_MS), ...(signal ? [signal] : [])]),
    })
    return res.ok ? at : null
  } catch {
    if (signal?.aborted) throw new StoppedError('Stopped')
    return null
  }
}

async function estimate(model: string, body: object, signal?: AbortSignal): Promise<number> {
  for (let tries = 1; ; tries++) {
    const a = await call(`${base}/estimate/${model}`, { body, signal })
    if (signal?.aborted) throw new StoppedError('Stopped')
    if (a.status === 200) {
      const usd = typeof a.body.usd === 'string' || typeof a.body.usd === 'number' ? Number(a.body.usd) : NaN
      if (!(usd > 0)) throw new HiggsfieldError('Higgsfield sent no price for a picture.')
      return usd
    }
    const again = a.status === 0 || a.status === 429 || a.status >= 500
    if (!again || tries >= 3) throw problem(a.status)
    await pause(1000 * tries + jitter(), signal)
  }
}

/** Sends the order until there is a clear answer. Returns the address to ask for its state. */
async function submit(model: string, body: object, order: Order, until: number, signal?: AbortSignal): Promise<string> {
  for (let tries = 1; ; tries++) {
    const a = await call(`${base}/${model}`, { body, key: order.key, signal })
    let wait = 1000 * 2 ** (tries - 1) + jitter()
    if (a.status === 0) order.open ||= a.sent
    else if (a.status >= 200 && a.status < 300) {
      order.open = true
      const id = a.body.request_id
      if (typeof id === 'string' && /^[\w-]{8,80}$/.test(id)) {
        order.ref = id
        const given = typeof a.body.status_url === 'string' ? URL.parse(a.body.status_url) : null
        return given?.origin === new URL(base).origin ? given.href : `${base}/requests/${id}/status`
      }
    } else if (a.status === 429) {
      // Nothing was created. The same order may be sent again when the queue has room.
      wait = a.retryAfterMs
      tries--
    } else if (a.status < 500) throw problem(a.status)
    // 503 is a clear no. Other server errors leave open whether the order got through.
    else if (a.status !== 503) order.open = true
    if (signal?.aborted) throw new StoppedError('Stopped')
    if (tries >= SUBMIT_TRIES || Date.now() + wait * timeScale > until) throw problem(a.status)
    await pause(wait, signal)
  }
}

/** Waits for the picture and returns its address. */
async function finished(statusUrl: string, order: Order, until: number, signal?: AbortSignal): Promise<string> {
  for (let wait = 2000; ; wait = Math.min(wait * 1.5, 10_000)) {
    await pause(wait + jitter(), signal)
    if (Date.now() > until) throw new HiggsfieldError(`Higgsfield did not finish a picture within ${DEADLINE_MS / 60_000} minutes.`)
    const a = await call(statusUrl, { signal })
    if (signal?.aborted) throw new StoppedError('Stopped')
    if (a.status === 0 || a.status === 429 || a.status >= 500) continue
    if (a.status !== 200) throw problem(a.status)
    const { status } = a.body
    if (!['completed', 'failed', 'nsfw', 'canceled'].includes(String(status))) continue
    order.open = false
    if (status === 'nsfw') throw new ImageRefused('The safety filter refused this picture.')
    if (status !== 'completed') throw new HiggsfieldError(`Higgsfield could not make a picture (${String(status)}). It was not charged.`)
    const url = (a.body.images as { url?: unknown }[] | undefined)?.[0]?.url
    return typeof url === 'string' ? url : ''
  }
}

const safe = (address: string) => { const u = URL.parse(address); return u !== null && (u.protocol === 'https:' || u.origin === new URL(base).origin) }

/** Without the key: pictures are stored on a public file host. */
async function download(url: string, signal?: AbortSignal): Promise<Buffer> {
  const broken = new HiggsfieldError('Higgsfield made a picture, but it could not be downloaded.')
  if (!safe(url)) throw broken
  for (let tries = 1; ; tries++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.any([AbortSignal.timeout(DOWNLOAD_MS), ...(signal ? [signal] : [])]) })
      if (!res.ok || !res.body || !safe(res.url)) throw broken
      const parts: Uint8Array[] = []
      let size = 0
      for await (const part of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += part.length
        if (size > MAX_BYTES) throw broken
        parts.push(part)
      }
      return Buffer.concat(parts)
    } catch {
      if (signal?.aborted) throw new StoppedError('Stopped')
      if (tries >= 3) throw broken
      await pause(1000 * tries, signal)
    }
  }
}
