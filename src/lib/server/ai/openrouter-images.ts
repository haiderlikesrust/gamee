import { nanoid } from 'nanoid'
import { DAY } from '../rate'
import { kvGet, kvSet } from '../db'
import { ImageRefused } from './higgsfield'
import {
  address, aiPaused, AiPausedError, BudgetError, generationCost, getJson, headers, holdRoom, limitReached, mayRetry, readFailure, reportCharge,
  RequestError, resumeAi, retryPause, siteRoom, sleep, sse, StoppedError, type ApiFailure, type ChatInput,
} from './openrouter'

// Pictures from OpenRouter. They have an address and a price list of their own. The promises are those of openrouter.ts:
// the worst case fits the budget before anything is sent, every generation is booked once by its id, a used up credit
// stops all AI work, and play money stays under its limit.
//
// A picture is billed in full or not at all: one that failed, or that nobody waited for, costs nothing. So a request that
// certainly made no picture is sent again. One whose end nobody saw is looked up by its id first and never just repeated.

export type Quality = 'low' | 'medium' | 'high'
export type Aspect = '1:1' | '16:9'

export interface PictureInput {
  model: string
  /** Not every model can look at a picture. The words are asked for once it is known whether the reference goes along. */
  prompt: (hasReference: boolean) => string
  aspect: Aspect
  quality: Quality
  /** A picture to go by, as PNG or JPEG. */
  reference?: Buffer
  /** Dollars this picture may cost at worst. Asked again before every try. */
  budgetUsd: () => number
  onCharge: ChatInput['onCharge']
  /**
   * Called with the id as soon as OpenRouter has the request, long before the picture is there. Who writes it down can look
   * the price up later, so nothing is booked here for a request whose end nobody saw. See PictureLost.
   */
  onSent?: (generationId: string) => void
  signal?: AbortSignal
}

/** The connection broke while the picture was being made, and nobody can tell yet whether it was billed. */
export class PictureLost extends Error { override name = 'PictureLost' }

/** A picture takes up to two minutes, with a queue in front of it a little longer. */
const TOTAL_MS = 4 * 60_000
/** While a picture is being made, a streamed answer sends a sign of life every few seconds. */
let idleMs = 60_000
const ATTEMPTS = 3
/** Tests only. */
export function useIdleLimit(ms: number) {
  if (!process.env.VITEST) throw new Error('useIdleLimit is only for tests')
  idleMs = ms
}

// ---- Prices -----------------------------------------------------------------

interface Price { billable: string; unit: string; cost_usd: number }
interface Values { type: string; values?: string[]; max?: number }
/** What every provider of a model takes, and the most that any of them asks. */
interface PictureModel { at: number; prices: Price[]; can: Record<string, Values>; streams: boolean }

const KEY = 'openrouter.pictures'

/** Only parameters that every provider of the model knows, because nobody can tell which one will answer. */
async function fetchModel(model: string): Promise<PictureModel> {
  const body = (await getJson(`/images/models/${model}/endpoints`)) as { endpoints?: { supported_parameters?: Record<string, Values>; supports_streaming?: boolean; pricing?: Price[] }[] }
  const from = body.endpoints ?? []
  const can = { ...from[0]?.supported_parameters }
  for (const name of Object.keys(can)) if (!from.every((e) => e.supported_parameters?.[name])) delete can[name]
  const prices = from.flatMap((e) => e.pricing ?? []).filter((p) => p.cost_usd > 0)
  if (!prices.some((p) => p.billable === 'output_image')) throw new RequestError(`OpenRouter has no fixed price for pictures of the model "${model}". Set MODEL_IMAGE to a model listed on openrouter.ai/models that makes pictures.`)
  return { at: Date.now(), prices, can, streams: from.every((e) => e.supports_streaming) }
}

async function pictureModel(model: string): Promise<PictureModel> {
  const known = kvGet<Record<string, PictureModel>>(KEY) ?? {}
  const old = known[model]
  if (old && Date.now() - old.at < DAY) return old
  try {
    const now = await fetchModel(model)
    kvSet(KEY, { ...known, [model]: now })
    return now
  } catch (e) {
    // Yesterday's prices are still a sound basis for a worst case. No prices are not.
    if (old) return old
    if ((e as { status?: number }).status === 404) throw new RequestError(`OpenRouter has no picture model "${model}". Set MODEL_IMAGE to one that is listed on openrouter.ai/models.`)
    throw e
  }
}

/** Tokens of one picture by GPT Image 2.5 and 2.6, from the table in OpenAI's image guide. It has no 16:9 (1536x864), so that one counts like the larger 1536x1024. */
const GPT: Record<Aspect, Record<Quality, number>> = { '1:1': { low: 824, medium: 1449, high: 1756 }, '16:9': { low: 664, medium: 1132, high: 1372 } }

/** The most tokens a picture has. Models without a table get what the largest picture of their kind has. */
const pictureTokens = (i: Pick<PictureInput, 'model' | 'aspect' | 'quality'>) =>
  /^openai\/gpt-image-2\.[56]\b/.test(i.model) ? GPT[i.aspect][i.quality] * 1.1 : i.model.startsWith('openai/') ? 7100 : 4000
/** OpenAI cuts a picture that goes along into at most 1536 pieces. One piece is one token. */
const REFERENCE_TOKENS = 1600
const BYTES_PER_TOKEN = 2.6 // Prose has more than 4. Lower counts more tokens.
const MEGAPIXELS = 2.1

/** The most one request can cost, in dollars. */
function worstCase(m: PictureModel, i: Order): number {
  const most = (kind: string, tokens: number, pictures: number) => Math.max(0, ...m.prices.filter((p) => p.billable === kind)
    .map((p) => p.cost_usd * (p.unit === 'token' ? tokens : p.unit === 'megapixel' ? MEGAPIXELS * pictures : pictures)))
  return most('output_image', pictureTokens(i), 1) + most('input_image', i.reference ? REFERENCE_TOKENS : 0, i.reference ? 1 : 0)
    + most('input_text', Math.ceil(Buffer.byteLength(i.prompt) / BYTES_PER_TOKEN) + 100, 1)
}

// ---- One picture --------------------------------------------------------------

type Order = Omit<PictureInput, 'prompt'> & { prompt: string }

/** Returns the picture as it was sent. Not decoded yet, so treat it as untrusted. */
export async function openRouterImage(asked: PictureInput): Promise<Buffer> {
  const { signal } = asked
  const model = await pictureModel(asked.model)
  const reference = model.can.input_references ? asked.reference : undefined
  const input: Order = { ...asked, reference, prompt: asked.prompt(reference !== undefined) }
  const worst = worstCase(model, input)
  let lastError = 'no answer'
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (signal?.aborted) throw new StoppedError('Stopped')
    const paused = aiPaused()
    if (paused) throw new AiPausedError(paused.reason)
    if (input.budgetUsd() < worst) throw new BudgetError(`Not enough budget left for a picture, which can cost up to $${worst.toFixed(3)}`)
    if (siteRoom().left < worst) limitReached()
    const release = holdRoom(worst)
    if (!release) {
      // Another request holds the rest of the limit. Most of a hold comes back when that request ends.
      await sleep(3000, signal)
      attempt--
      continue
    }
    let a: Answer
    try {
      a = await ask(input, model)
      // Charge first, whatever happens next, so a crash after this line loses nothing.
      await book(a, worst, input)
    } finally {
      release()
    }
    if (a.picture) {
      resumeAi('request')
      return a.picture
    }
    if (signal?.aborted) throw new StoppedError('Stopped')
    lastError = a.failure?.message?.slice(0, 200) || (a.status ? `status ${a.status}` : 'connection lost')
    if (a.lost) throw new PictureLost(`The connection broke while a picture was being made (${lastError})`)
    if (a.usage?.cost) throw new Error(`The picture model was paid and sent no picture: ${lastError}`)
    if (refused(a.failure)) throw new ImageRefused('The safety filter refused this picture.')
    if (!mayRetry(a.status, a.failure)) throw new RequestError(`The picture model refused the request: ${lastError}`)
    if (attempt < ATTEMPTS) await sleep(retryPause(attempt, a.retryAfter), signal)
  }
  throw new Error(`The picture model did not answer after ${ATTEMPTS} tries: ${lastError}`)
}

/** Asking for the same picture again would only be refused again. */
const refused = (f: ApiFailure | null | undefined) => f?.code === 'moderation_blocked' || /moderation|safety system|content policy|safety filter/i.test(`${f?.metadata?.error_type ?? ''} ${f?.message ?? ''}`)

interface Usage { cost?: number | null }
/** lost: OpenRouter had the request, and then nothing more was heard. */
/** unseen: lost, and not even its id is known. */
interface Answer { id: string; unseen?: boolean; picture?: Buffer; usage?: Usage; status?: number; failure?: ApiFailure | null; retryAfter?: number; lost?: boolean }

async function book(a: Answer, worst: number, { onCharge, onSent }: Order) {
  if (typeof a.usage?.cost === 'number') return a.usage.cost > 0 ? reportCharge(onCharge, a.id, a.usage.cost, 'usage') : undefined
  if (!a.picture && !a.lost) return // Failed, and that is not billed.
  // Nobody can look it up, so it counts as made.
  if (a.unseen) return reportCharge(onCharge, a.id, worst, 'unknown')
  // The caller has the id and looks it up himself, also after a crash.
  if (a.lost && onSent) return
  const cost = await generationCost(a.id)
  if (typeof cost === 'number') { if (cost > 0) reportCharge(onCharge, a.id, cost, 'generation') }
  // A lost request without a record was not billed. Otherwise there is a picture, or nobody could be asked.
  else if (a.picture || cost === 'unknown') reportCharge(onCharge, a.id, worst, a.picture ? 'estimate' : 'unknown')
}

/** The connection was there and broke. Without one, nothing was asked for. */
const BROKE = new Set(['ECONNRESET', 'EPIPE', 'ETIMEDOUT', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'])

async function ask(input: Order, m: PictureModel): Promise<Answer> {
  const answer: Answer = { id: '' }
  const abort = new AbortController()
  const stop = () => abort.abort()
  if (input.signal?.aborted) stop()
  input.signal?.addEventListener('abort', stop, { once: true })
  const total = setTimeout(stop, TOTAL_MS)
  let idle: NodeJS.Timeout | undefined
  const alive = () => { clearTimeout(idle); idle = setTimeout(stop, idleMs) }
  // OpenAI does not stream a picture that goes by another one and refuses the request, whatever the list of the model says.
  const streams = m.streams && !input.reference
  const takes = (name: string, value: string) => (m.can[name] && (m.can[name].values?.includes(value) ?? true) ? { [name]: value } : {})
  try {
    if (streams) alive()
    const res = await fetch(address('/images'), {
      method: 'POST', headers: headers(), signal: abort.signal,
      body: JSON.stringify({
        model: input.model, prompt: input.prompt, ...(streams ? { stream: true } : {}),
        ...takes('aspect_ratio', input.aspect), ...takes('quality', input.quality), ...takes('resolution', '1K'), ...takes('output_format', 'png'),
        ...(input.reference ? { input_references: [{ type: 'image_url', image_url: { url: dataUrl(input.reference) } }] } : {}),
      }),
    })
    if (!res.ok) return { ...answer, ...(await readFailure(res)) }
    // From here on a picture may be on its way, and somebody may have to pay for it.
    answer.id = res.headers.get('x-generation-id') || `unknown-${nanoid()}`
    answer.lost = true
    input.onSent?.(answer.id)
    if (!(res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      const body = (await res.json()) as { data?: { b64_json?: string }[]; usage?: Usage; error?: ApiFailure }
      return settle(answer, body.data?.[0]?.b64_json, body.usage, body.error ?? { message: 'It sent no picture' })
    }
    if (!res.body) throw new Error('empty reply')
    for await (const e of sse(res.body, alive)) {
      if (e.error || e.type === 'error') return settle(answer, undefined, undefined, (e.error ?? { message: 'It stopped halfway' }) as ApiFailure)
      if (e.type === 'image_generation.completed') return settle(answer, e.b64_json as string, e.usage as Usage, null)
    }
    throw new Error('It ended without a picture')
  } catch (e) {
    // Without an id a streamed request was never accepted: refused, not found, or no answer at all. Nothing ran.
    // One that is not streamed says nothing until the picture is there. Once it was on its way, it may have been made and billed.
    const unseen = !streams && !answer.id && (abort.signal.aborted || BROKE.has(String((e as { cause?: { code?: string } }).cause?.code)))
    return { ...answer, ...(unseen ? { id: `unknown-${nanoid()}`, lost: true, unseen } : {}), failure: { message: abort.signal.aborted ? 'timed out' : (e as Error).message } }
  } finally {
    clearTimeout(total)
    clearTimeout(idle)
    input.signal?.removeEventListener('abort', stop)
    abort.abort()
  }
}

/** There is an end: a picture, or a failure that costs nothing. */
function settle(a: Answer, base64: string | undefined, usage: Usage | undefined, failure: ApiFailure | null): Answer {
  if (base64) return { id: a.id, picture: Buffer.from(base64, 'base64'), usage }
  const code = Number(failure?.code)
  return { id: a.id, usage, failure, status: code >= 400 ? code : undefined }
}

const dataUrl = (b: Buffer) => `data:image/${b[0] === 0x89 ? 'png' : 'jpeg'};base64,${b.toString('base64')}`
