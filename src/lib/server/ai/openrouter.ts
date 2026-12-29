import { nanoid } from 'nanoid'
import { USD } from '../../types'
import { addEvent, all, booksHeld, get, kvGet, kvSet, run, tx } from '../db'
import { noteTime } from './times'
import { env } from '../env'
import { stoppedSince } from '../stops'

// OpenRouter client. Four promises to the rest of the app:
// - a request is never sent unless its worst case fits in the budget given
// - every generation that may have cost money is reported to onCharge exactly
//   once, keyed by its generation id, so retries cannot bill a game twice
// - when the shared credit runs out, every AI job stops, not just this one
// - play money never spends more than DEMO_AI_LIMIT_USD on real AI
// Pictures have an address of their own, see openrouter-images.ts. It keeps the same promises with what is exported here.

// ---- Messages ---------------------------------------------------------------

export type CacheControl = { type: 'ephemeral' }
export type ContentPart =
  | { type: 'text'; text: string; cache_control?: CacheControl }
  | { type: 'image_url'; image_url: { url: string } }
export interface ToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export type Message =
  | { role: 'system' | 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCall[]; reasoning_details?: unknown[] }
  | { role: 'tool'; tool_call_id: string; content: string }
export interface ToolDef { type: 'function'; function: { name: string; description: string; parameters: Record<string, unknown> } }

export interface Usage { promptTokens: number; completionTokens: number; cachedTokens: number }

export interface ChatInput {
  model: string
  messages: Message[]
  tools?: ToolDef[]
  /** Most output tokens wanted. Lowered when the budget cannot cover it. */
  maxTokens: number
  /** Below this the reply would be useless, so the request is not sent. */
  minTokens?: number
  /** Dollars this request may cost at worst. Asked again before every retry. */
  budgetUsd: () => number
  /** Called once per generation that cost (or may have cost) money. */
  onCharge: (generationId: string, usd: number, source: ChargeSource) => void
  /** Real token count of an earlier prefix of messages, for a tighter estimate. */
  known?: { tokens: number; messages: number }
  effort?: 'low' | 'medium' | 'high'
  responseFormat?: Record<string, unknown>
  /**
   * For conversations. `session` keeps every request on the provider that holds the cache.
   * `shared` names what opens the prompt, so later conversations can reuse it too.
   */
  cache?: { session: string; shared: string }
  /** The model may look on the web, so many times. A search costs about a cent, and what it finds is text of strangers. */
  search?: { uses: number; results: number }
  signal?: AbortSignal
}

/** Where a price came from. quoted: agreed before the request. unknown: the outcome was never learned. */
export type ChargeSource = 'usage' | 'generation' | 'estimate' | 'quoted' | 'unknown'
export interface ChatResult {
  id: string
  message: Extract<Message, { role: 'assistant' }>
  finishReason: string
  usage: Usage | null
  costUsd: number
}

// ---- Errors -----------------------------------------------------------------

/** The next request could cost more than what is left. */
export class BudgetError extends Error { override name = 'BudgetError' }
/** All AI work is paused. The job should wait, not fail. */
export class AiPausedError extends Error { override name = 'AiPausedError' }
/** The request itself is wrong. Retrying cannot help. */
export class RequestError extends Error { override name = 'RequestError' }
/** The worker is shutting down. */
export class StoppedError extends Error { override name = 'StoppedError' }

// ---- Connection -------------------------------------------------------------

let base = 'https://openrouter.ai/api/v1'
let timeScale = 1
/** Tests only: points the client at a fake server and shortens every wait. */
export function useFakeOpenRouter(url: string, scale = 0.001) {
  if (!process.env.VITEST) throw new Error('useFakeOpenRouter is only for tests')
  base = url
  timeScale = scale
  models = undefined
  creditCache = undefined
}

const CONNECT_MS = 60_000
const IDLE_MS = 120_000
const TOTAL_MS = 15 * 60_000
const ATTEMPTS = 4

export const address = (path: string) => base + path
export function headers() {
  const key = env().OPENROUTER_API_KEY
  if (!key) throw new RequestError('OPENROUTER_API_KEY is not set. Add it to .env.local and restart the worker.')
  return { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', 'X-Title': 'Ploot' }
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new StoppedError('Stopped'))
    const stop = () => { clearTimeout(t); reject(new StoppedError('Stopped')) }
    const t = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve() }, ms * timeScale)
    signal?.addEventListener('abort', stop, { once: true })
  })

export async function getJson(path: string): Promise<unknown> {
  const res = await fetch(base + path, { headers: headers(), signal: AbortSignal.timeout(20_000) })
  if (!res.ok) throw Object.assign(new Error(`OpenRouter ${path.split('?')[0]} answered ${res.status}`), { status: res.status })
  return res.json()
}

// ---- Prices -----------------------------------------------------------------

/** Dollars per token. Some models charge more once the prompt passes a size. */
export interface PriceTier { minPrompt: number; prompt: number; cached: number; completion: number }
interface ModelInfo { tiers: PriceTier[]; maxCompletion: number }
type ModelTable = Record<string, ModelInfo>

const DAY = 86_400_000
let models: { at: number; table: ModelTable } | undefined

const price = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0 }

function readTier(p: Record<string, unknown>, minPrompt: number): PriceTier {
  return {
    minPrompt,
    // A prompt token costs the most when it is being written to the cache.
    prompt: Math.max(price(p.prompt), price(p.input_cache_write)),
    cached: price(p.input_cache_read) || price(p.prompt),
    completion: Math.max(price(p.completion), price(p.image_output), price(p.internal_reasoning)),
  }
}

async function fetchModels(): Promise<ModelTable> {
  const body = (await getJson('/models')) as { data?: { id: string; pricing?: Record<string, unknown>; top_provider?: { max_completion_tokens?: number | null } }[] }
  const table: ModelTable = {}
  for (const m of body.data ?? []) {
    // "-1" marks routers whose price is not known in advance. They cannot be budgeted.
    if (!m.pricing || Number(m.pricing.prompt) < 0) continue
    const overrides = Array.isArray(m.pricing.overrides) ? (m.pricing.overrides as Record<string, unknown>[]) : []
    const first = readTier(m.pricing, 0)
    const tiers = [first, ...overrides.map((o) => {
      const t = readTier({ ...m.pricing, ...o }, price(o.min_prompt_tokens))
      return { ...t, prompt: Math.max(t.prompt, first.prompt), completion: Math.max(t.completion, first.completion) }
    })].sort((a, b) => a.minPrompt - b.minPrompt)
    table[m.id] = { tiers, maxCompletion: m.top_provider?.max_completion_tokens ?? 32_000 }
  }
  if (!Object.keys(table).length) throw new Error('OpenRouter returned an empty price list')
  return table
}

async function modelInfo(id: string): Promise<ModelInfo> {
  models ??= kvGet<{ at: number; table: ModelTable }>('openrouter.models')
  const age = models ? Date.now() - models.at : Infinity
  // A model that is not in the table may be new, so look again, but not on every call.
  if (age > DAY || (!models?.table[id] && age > 60_000)) {
    try {
      models = { at: Date.now(), table: await fetchModels() }
      kvSet('openrouter.models', models)
    } catch (e) {
      // Yesterday's prices are still a sound basis for a worst case. No prices are not.
      if (!models) throw e
    }
  }
  const info = models?.table[id]
  if (!info) throw new RequestError(`OpenRouter has no fixed price for the model "${id}". Set the MODEL_ variable to a model id listed on openrouter.ai/models.`)
  return info
}

function tierFor(info: ModelInfo, promptTokens: number) {
  let tier = info.tiers[0]!
  for (const t of info.tiers) if (promptTokens >= t.minPrompt) tier = t
  return tier
}

export const priceOf = async (model: string, promptTokens: number) => tierFor(await modelInfo(model), promptTokens)

const PARTS_PER_TOKEN = 2 // Lower counts more tokens. A real first build with Sonnet 5.6 (24 Dec 2026) had 54,800 tokens in about 120 KB of code and prose, so 2.2 bytes each.
const IMAGE_TOKENS = 1600 // The screenshots sent are about 450.

function measure(messages: Message[]) {
  let bytes = 0
  let images = 0
  for (const m of messages) {
    bytes += 24
    if (typeof m.content === 'string') bytes += Buffer.byteLength(m.content)
    else for (const p of m.content ?? []) { if (p.type === 'text') bytes += Buffer.byteLength(p.text); else images++ }
    if (m.role === 'assistant') {
      if (m.tool_calls) bytes += Buffer.byteLength(JSON.stringify(m.tool_calls))
      if (m.reasoning_details) bytes += Buffer.byteLength(JSON.stringify(m.reasoning_details))
    }
  }
  return Math.ceil(bytes / PARTS_PER_TOKEN) + images * IMAGE_TOKENS
}

/** Deliberately high: the budget guard relies on the real count being lower. */
export function estimatePromptTokens(input: Pick<ChatInput, 'messages' | 'tools' | 'known' | 'responseFormat'>) {
  if (input.known) return Math.ceil(input.known.tokens * 1.02) + measure(input.messages.slice(input.known.messages)) + 200
  const extra = JSON.stringify([input.tools ?? [], input.responseFormat ?? null]).length
  return measure(input.messages) + Math.ceil(extra / PARTS_PER_TOKEN) + 800
}

// ---- Platform-wide pause ----------------------------------------------------

const PAUSE_KEY = 'ai.pause'
export const LOW_CREDIT_USD = 2
const RETRY_MS = 5 * 60_000
/**
 * provider: OpenRouter refused. The next request that works ends it.
 * floor: our own $2 reserve. Only a higher balance ends it, because requests still work.
 * limit: DEMO_AI_LIMIT_USD is used up. Only a different limit ends it.
 * owner: the stop switch, see stops.ts. It is never stored here, and only "go" ends it.
 * books: the database came back from a copy, and what was spent since then is not in it yet. Not stored either.
 */
type PauseCause = 'provider' | 'floor' | 'limit' | 'owner' | 'books'
export interface PauseState { reason: string; since: number; retryAt: number; games: string[]; cause: PauseCause; limitUsd: number | null }

const limitChanged = (p: PauseState) => p.cause === 'limit' && p.limitUsd !== siteLimit()

/** The pause in force right now, or null. After retryAt one job may try again. */
export function aiPaused(): PauseState | null {
  const since = stoppedSince('building')
  if (since !== null) return { reason: 'The owner of this site has paused building.', since, retryAt: Infinity, games: [], cause: 'owner', limitUsd: null }
  const books = booksHeld()
  if (books) return { reason: 'This site was put back from a copy, and what the AI has cost since then is counted first.', since: books.foundAt, retryAt: Infinity, games: [], cause: 'books', limitUsd: null }
  const p = kvGet<PauseState>(PAUSE_KEY)
  return p && Date.now() < p.retryAt && !limitChanged(p) ? p : null
}

/** Stops every AI job. Each affected game gets one event per outage, not one per retry. */
export function pauseAi(reason: string, cause: PauseCause = 'provider') {
  const old = kvGet<PauseState>(PAUSE_KEY)
  const told = new Set(old?.games ?? [])
  const next = cause === 'limit' ? '' : ' It tries again every 5 minutes, and nothing you funded is lost.'
  for (const { game_id } of all<{ game_id: string }>(`SELECT DISTINCT game_id FROM jobs WHERE status IN ('queued','running')`)) {
    if (told.has(game_id)) continue
    told.add(game_id)
    addEvent(game_id, 'warn', 'ai_paused', `Building is paused. ${reason}${next}`)
  }
  kvSet(PAUSE_KEY, { reason, since: old?.since ?? Date.now(), retryAt: Date.now() + RETRY_MS, games: [...told], cause, limitUsd: cause === 'limit' ? siteLimit() : null } satisfies PauseState)
  if (old?.reason !== reason) console.warn(`[ai] paused: ${reason}`)
}

/** Called with proof that credit is back: a request that succeeded, or a balance above the floor. */
export function resumeAi(proof: 'request' | 'balance') {
  const p = kvGet<PauseState>(PAUSE_KEY)
  if (!p) return
  if (p.cause === 'limit' ? !limitChanged(p) : (p.cause === 'floor') !== (proof === 'balance')) return
  run('DELETE FROM kv WHERE key = ?', PAUSE_KEY)
  for (const g of p.games) addEvent(g, 'good', 'ai_resumed', 'Building has started again.')
  console.log('[ai] resumed')
}

// ---- Site-wide limit for play money -------------------------------------------

/** Dollars the whole site may spend on AI, or null when coins are real or the AI is not. */
const siteLimit = () => (env().CHAIN_MODE === 'demo' && env().AI_MODE === 'openrouter' ? env().DEMO_AI_LIMIT_USD : null)

const LOOSE_KEY = 'ai.spend.loose'
const HOLD_KEY = 'ai.holds'
type Holds = Record<string, { usd: number; until: number }>

/** Everything real AI has cost so far, in dollars. The demo builder writes play spending into the ledger, which does not count. */
export function siteSpendUsd(): number {
  const games = get<{ s: number | null }>(`SELECT -SUM(usd) s FROM ledger WHERE kind = 'ai_spend' AND ref NOT LIKE 'demo-%'`)?.s ?? 0
  return (games + (kvGet<number>(LOOSE_KEY) ?? 0)) / USD
}

/** left: under the limit. free: left, minus what requests that are running right now may still cost. */
export function siteRoom(): { left: number; free: number } {
  const limit = siteLimit()
  if (limit === null) return { left: Infinity, free: Infinity }
  const left = limit - siteSpendUsd()
  const held = Object.values(kvGet<Holds>(HOLD_KEY) ?? {}).reduce((s, h) => s + (h.until > Date.now() ? h.usd : 0), 0)
  return { left, free: left - held }
}

/**
 * Claims room for one request, so two builds, or the site and the worker, cannot both spend the last dollar.
 * Returns the release function, or null when the room is gone.
 */
export function holdRoom(usd: number): (() => void) | null {
  if (siteLimit() === null) return () => {}
  return tx(() => {
    if (siteRoom().free < usd) return null
    const id = nanoid()
    const live = Object.entries(kvGet<Holds>(HOLD_KEY) ?? {}).filter(([, h]) => h.until > Date.now())
    // The end time only matters after a crash.
    kvSet(HOLD_KEY, Object.fromEntries([...live, [id, { usd, until: Date.now() + TOTAL_MS + 60_000 }]]))
    return () => tx(() => {
      const { [id]: _done, ...rest } = kvGet<Holds>(HOLD_KEY) ?? {}
      kvSet(HOLD_KEY, rest)
    })
  })
}

/** Reports a charge. What no game paid for is added up here, because the ledger only knows games. */
export function reportCharge(onCharge: ChatInput['onCharge'], ref: string, usd: number, source: ChargeSource) {
  tx(() => {
    onCharge(ref, usd, source)
    if (get(`SELECT 1 FROM ledger WHERE kind = 'ai_spend' AND ref = ?`, ref)) return
    kvSet(LOOSE_KEY, (kvGet<number>(LOOSE_KEY) ?? 0) + Math.ceil(usd * USD))
  })
}

export function limitReached(): never {
  const limit = siteLimit() ?? 0
  const reason = `The site has used $${siteSpendUsd().toFixed(2)} of the $${limit.toFixed(2)} it may spend on real AI in demo mode. To go on, raise DEMO_AI_LIMIT_USD in .env.local and restart.`
  pauseAi(reason, 'limit')
  throw new AiPausedError(reason)
}

// ---- Credit -------------------------------------------------------------------

let creditCache: { at: number; usd: number | null; used: number | null } | undefined

/** What the key was charged in all, and what the books of this site knew of at that moment. In the database, so every copy has both. */
export const KEY_USED = 'ai.key.used'
export interface KeyUsed { usd: number; booked: number }

/** What the API key may still spend, where null means that it has no limit of its own, and what it was charged so far. */
export async function credits(): Promise<{ remainingUsd: number | null; usedUsd: number | null }> {
  if (env().AI_MODE === 'demo') return { remainingUsd: null, usedUsd: null }
  if (!creditCache || Date.now() - creditCache.at > 60_000) {
    const body = (await getJson('/key')) as { data?: { limit_remaining?: number | null; usage?: number } }
    const { limit_remaining: left, usage } = body.data ?? {}
    creditCache = { at: Date.now(), usd: typeof left === 'number' ? left : null, used: typeof usage === 'number' ? usage : null }
    // Not while the books are held: a restore is compared with the number in the copy.
    if (creditCache.used !== null && !booksHeld()) kvSet(KEY_USED, { usd: creditCache.used, booked: siteSpendUsd() } satisfies KeyUsed)
  }
  return { remainingUsd: creditCache.usd, usedUsd: creditCache.used }
}

/** Call before starting paid work. Pauses everything when the shared credit is nearly gone. */
export async function requireCredit() {
  const paused = aiPaused()
  if (paused) throw new AiPausedError(paused.reason)
  // Five cents do not buy a single useful step.
  if (siteRoom().left < 0.05) limitReached()
  let left: number | null
  try {
    left = (await credits()).remainingUsd
  } catch (e) {
    if ((e as { status?: number }).status === 401) return rejectKey()
    return // The balance endpoint being down is no reason to stop. A real shortage answers 402.
  }
  if (left !== null && left < LOW_CREDIT_USD) {
    creditCache = undefined
    const reason = 'The platform is topping up its AI credit.'
    pauseAi(reason, 'floor')
    throw new AiPausedError(reason)
  }
  resumeAi('balance')
}

function rejectKey(): never {
  const reason = 'The AI provider did not accept the platform key.'
  console.error('[ai] OpenRouter answered 401. Check OPENROUTER_API_KEY.')
  pauseAi(reason)
  throw new AiPausedError(reason)
}

// ---- Chat -------------------------------------------------------------------

interface RawUsage { prompt_tokens?: number; completion_tokens?: number; cost?: number | null; prompt_tokens_details?: { cached_tokens?: number } | null }
export interface ApiFailure { code?: number | string; message?: string; metadata?: { limit_source?: string; error_type?: string } }
interface Partial { id: string; /** Who answered, and when the first of it came. */ provider?: string; first?: number; content: string; calls: ToolCall[]; reasoning: Record<string, unknown>[]; finish: string; usage: RawUsage | null; failure: ApiFailure | null }

/** Sends one request, with retries. Resolves only with a complete reply. */
export async function chat(input: ChatInput): Promise<ChatResult> {
  const info = await modelInfo(input.model)
  const promptTokens = estimatePromptTokens(input)
  const tier = tierFor(info, promptTokens)
  let lastError = 'no answer'

  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (input.signal?.aborted) throw new StoppedError('Stopped')
    const paused = aiPaused()
    if (paused) throw new AiPausedError(paused.reason)

    // Budget guard: shrink the reply until the worst case fits, or do not send.
    const promptCost = promptTokens * tier.prompt
    const tokensFor = (usd: number) => Math.min(input.maxTokens, info.maxCompletion, tier.completion > 0 ? Math.floor((usd - promptCost) / tier.completion) : Infinity)
    const minTokens = input.minTokens ?? 1
    const budgetUsd = input.budgetUsd()
    if (tokensFor(budgetUsd) < minTokens) throw new BudgetError('Not enough budget left for another step')
    const room = siteRoom()
    if (tokensFor(room.left) < minTokens) limitReached()
    const maxTokens = tokensFor(Math.min(budgetUsd, room.free))
    const worstCase = promptCost + maxTokens * tier.completion
    const release = maxTokens < minTokens ? null : holdRoom(worstCase)
    if (!release) {
      // Another request holds the rest of the limit. Most of a hold comes back when that request ends.
      await sleep(3000, input.signal)
      attempt--
      continue
    }

    // Charge first, whatever happened, so a crash after this line loses nothing.
    let outcome: Outcome
    let costUsd = 0
    const asked = Date.now()
    try {
      outcome = await attemptOnce(input, maxTokens)
      const ms = Date.now() - asked
      if (outcome.reached) {
        const known = await settleCost(outcome.partial, tier, worstCase)
        costUsd = known.usd
        if (known.usd > 0) reportCharge(input.onCharge, known.ref, known.usd, known.source)
      }
      noteAsk(input.model, asked, ms, outcome, costUsd)
    } finally {
      release()
    }
    if (outcome.ok) {
      resumeAi('request')
      const p = outcome.partial
      return {
        id: p.id, finishReason: p.finish, costUsd,
        usage: p.usage ? { promptTokens: p.usage.prompt_tokens ?? 0, completionTokens: p.usage.completion_tokens ?? 0, cachedTokens: p.usage.prompt_tokens_details?.cached_tokens ?? 0 } : null,
        message: {
          role: 'assistant', content: p.content || null,
          ...(p.calls.length ? { tool_calls: p.calls } : {}),
          // Reasoning models need their own notes back to continue after a tool call.
          ...(p.reasoning.length ? { reasoning_details: p.reasoning } : {}),
        },
      }
    }

    if (input.signal?.aborted) throw new StoppedError('Stopped')
    const { status, failure, retryAfter } = outcome
    lastError = failure?.message?.slice(0, 200) || (status ? `status ${status}` : 'connection lost')
    if (!mayRetry(status, failure)) throw new RequestError(`The AI provider refused the request: ${lastError}`)
    if (attempt < ATTEMPTS) await sleep(retryPause(attempt, retryAfter), input.signal)
  }
  throw new Error(`The AI provider did not answer after ${ATTEMPTS} tries: ${lastError}`)
}

/** Whether the same request may work in a moment. When the key or the credit is the problem, all AI work pauses. */
export function mayRetry(status: number | undefined, failure: ApiFailure | null | undefined): boolean {
  const source = failure?.metadata?.limit_source
  if (status === 401) rejectKey()
  // 402 is an empty balance, unless only the requests running right now fill it. 403 can be the key's own spending cap.
  if ((status === 402 && source !== 'openrouter_in_flight_budget') || (status === 403 && source === 'openrouter_key_limit')) {
    const reason = 'The platform is topping up its AI credit.'
    pauseAi(reason)
    throw new AiPausedError(reason)
  }
  return status === undefined || status === 402 || status === 408 || status === 409 || status === 429 || status >= 500
}

export const retryPause = (attempt: number, retryAfter?: number) => Math.min(retryAfter ?? 1500 * 2 ** attempt, 60_000) + Math.random() * 500

/** What a refused request says about itself. */
export async function readFailure(res: Response): Promise<{ status: number; failure?: ApiFailure; retryAfter?: number }> {
  const body = (await res.json().catch(() => null)) as { error?: ApiFailure } | null
  const after = Number(res.headers.get('retry-after'))
  return { status: res.status, failure: body?.error, retryAfter: after > 0 ? after * 1000 : undefined }
}

type Outcome = { partial: Partial; reached: boolean; ok: boolean; status?: number; failure?: ApiFailure | null; retryAfter?: number }

function noteAsk(model: string, asked: number, ms: number, { partial: p, ok, failure }: Outcome, usd: number) {
  noteTime('ask', ms, {
    model, provider: p.provider, first: p.first && p.first - asked, in: p.usage?.prompt_tokens, cached: p.usage?.prompt_tokens_details?.cached_tokens, out: p.usage?.completion_tokens,
    usd, ok, ...(!ok && { error: String(failure?.message ?? '').slice(0, 120) }),
  })
}

async function attemptOnce(input: ChatInput, maxTokens: number): Promise<Outcome> {
  const partial: Partial = { id: '', content: '', calls: [], reasoning: [], finish: '', usage: null, failure: null }
  const abort = new AbortController()
  const stop = () => abort.abort()
  input.signal?.addEventListener('abort', stop, { once: true })
  const total = setTimeout(stop, TOTAL_MS)
  let idle = setTimeout(stop, CONNECT_MS)
  // Once OpenRouter has accepted the request, assume the model ran and may be billed.
  let reached = false
  try {
    const claude = input.model.startsWith('anthropic/')
    const res = await fetch(`${base}/chat/completions`, {
      method: 'POST', headers: headers(), signal: abort.signal,
      body: JSON.stringify({
        model: input.model, messages: input.messages, max_tokens: maxTokens, stream: true,
        ...(input.tools?.length || input.search ? { tools: [...(input.tools ?? []), ...(input.search ? [{ type: 'openrouter:web_search', parameters: { engine: 'exa', max_results: input.search.results, max_uses: input.search.uses, max_characters: 4000 } }] : [])] } : {}),
        ...(input.effort ? { reasoning: { effort: input.effort } } : {}),
        ...(input.responseFormat ? { response_format: input.responseFormat } : {}),
        ...(input.cache ? {
          session_id: input.cache.session,
          // Claude: moves the cache point along as the conversation grows.
          // OpenAI: does that on its own, and the key sends equal openings to the same cache.
          ...(claude ? { cache_control: { type: 'ephemeral' } } : { prompt_cache_key: input.cache.shared }),
        } : {}),
      }),
    })
    partial.id = res.headers.get('x-generation-id') ?? ''
    if (!res.ok) return { partial, reached: false, ok: false, ...(await readFailure(res)) }
    reached = true
    if (!res.body) throw new Error('empty reply')
    for await (const data of sse(res.body, () => { clearTimeout(idle); idle = setTimeout(stop, IDLE_MS) })) readChunk(partial, data)
    if (partial.failure) {
      const code = Number(partial.failure.code)
      return { partial, reached: Boolean(partial.id), ok: false, status: Number.isFinite(code) && code >= 400 ? code : undefined, failure: partial.failure }
    }
    const complete = partial.finish !== '' && partial.finish !== 'error' && Boolean(partial.id)
    return { partial, reached, ok: complete }
  } catch (e) {
    // Never reached means refused, DNS failure or no answer at all: nothing ran.
    return { partial, reached, ok: false, failure: { message: abort.signal.aborted ? 'timed out' : (e as Error).message } }
  } finally {
    clearTimeout(total)
    clearTimeout(idle)
    input.signal?.removeEventListener('abort', stop)
    abort.abort()
  }
}

export async function* sse(body: ReadableStream<Uint8Array>, onData: () => void): AsyncGenerator<Record<string, unknown>> {
  const decoder = new TextDecoder()
  let buffer = ''
  for await (const bytes of body as unknown as AsyncIterable<Uint8Array>) {
    onData()
    buffer += decoder.decode(bytes, { stream: true })
    let end: number
    while ((end = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, end).trim()
      buffer = buffer.slice(end + 1)
      // Lines starting with ":" are keep-alives.
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (data === '[DONE]') return
      yield JSON.parse(data) as Record<string, unknown>
    }
  }
}

interface Delta {
  content?: string | null
  tool_calls?: { index?: number; id?: string; function?: { name?: string; arguments?: string } }[]
  reasoning_details?: Record<string, unknown>[]
}

function readChunk(p: Partial, chunk: Record<string, unknown>) {
  if (typeof chunk.id === 'string' && chunk.id) p.id = chunk.id
  if (typeof chunk.provider === 'string') p.provider = chunk.provider
  if (chunk.usage) p.usage = chunk.usage as RawUsage
  if (chunk.error) p.failure = chunk.error as ApiFailure
  const choice = (chunk.choices as { delta?: Delta; finish_reason?: string | null; error?: ApiFailure }[] | undefined)?.[0]
  if (!choice) return
  if (choice.error) p.failure = choice.error
  if (choice.finish_reason) p.finish = choice.finish_reason
  const d = choice.delta
  if (!d) return
  if (d.content || d.tool_calls?.length || d.reasoning_details?.length) p.first ??= Date.now()
  if (d.content) p.content += d.content
  for (const c of d.tool_calls ?? []) {
    const i = c.index ?? 0
    const call = (p.calls[i] ??= { id: '', type: 'function', function: { name: '', arguments: '' } })
    if (c.id) call.id = c.id
    if (c.function?.name) call.function.name ||= c.function.name
    if (c.function?.arguments) call.function.arguments += c.function.arguments
  }
  for (const r of d.reasoning_details ?? []) {
    const old = p.reasoning.find((x) => x.index === r.index && x.type === r.type)
    if (!old || r.index === undefined) { p.reasoning.push({ ...r }); continue }
    for (const [k, v] of Object.entries(r)) {
      const joined = typeof v === 'string' && ['text', 'summary', 'data', 'signature'].includes(k) && typeof old[k] === 'string'
      if (v !== null && v !== undefined) old[k] = joined ? (old[k] as string) + v : v
    }
  }
}

/**
 * What a generation cost, looked up by its id. 'none': there is no record of it, so it was not billed, or not yet.
 * 'unknown': nobody could be asked. The record appears a moment after the request ends.
 */
export async function generationCost(id: string, waits = [400, 1200, 2500, 5000]): Promise<number | 'none' | 'unknown'> {
  let last: 'none' | 'unknown' = 'unknown'
  for (const wait of waits) {
    await sleep(wait)
    try {
      const body = (await getJson(`/generation?id=${encodeURIComponent(id)}`)) as { data?: { total_cost?: number } }
      if (typeof body.data?.total_cost === 'number') return body.data.total_cost
    } catch (e) { last = (e as { status?: number }).status === 404 ? 'none' : 'unknown' }
  }
  return last
}

/** The exact charge when OpenRouter tells us, otherwise the most it can have been. */
async function settleCost(p: Partial, tier: PriceTier, worstCase: number): Promise<{ ref: string; usd: number; source: ChargeSource }> {
  if (typeof p.usage?.cost === 'number') return { ref: p.id || `unknown-${nanoid()}`, usd: p.usage.cost, source: 'usage' }
  if (p.id.startsWith('gen-')) {
    const cost = await generationCost(p.id)
    if (typeof cost === 'number') return { ref: p.id, usd: cost, source: 'generation' }
  }
  const usd = p.usage
    ? (p.usage.prompt_tokens ?? 0) * tier.prompt + (p.usage.completion_tokens ?? 0) * tier.completion
    : worstCase
  return { ref: p.id || `unknown-${nanoid()}`, usd: Math.min(usd, worstCase), source: 'estimate' }
}
