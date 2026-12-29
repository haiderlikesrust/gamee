import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { blankEconomy } from '../src/lib/rules'
import type { Economy } from '../src/lib/types'

// A throwaway project folder with one tiny template, and fakes of both AI providers.

export const MANIFEST = {
  engine: 1, template: 'fps', title: 'Template', tagline: 'A template.', controls: [{ keys: 'WASD', action: 'Move' }],
  scoring: { label: 'Score', maxPerSecond: 100, maxPerRun: 50_000 },
  theme: { primary: '#336699', secondary: '#99aabb', accent: '#ffaa33', sky: '#88bbee', ground: '#556644', fog: '#aabbcc', time: 'day', weather: 'clear' },
  params: { enemySpeed: 3, waveSize: 6, showTips: true },
}
export const MAIN = `import { defineGame } from '@ploot/engine'\nimport { speed } from './rules.js'\nexport default defineGame({ speed })\n`

/**
 * Call before importing any server module: they read the environment and the working folder. The plan before the first build
 * is off, because these tests script every answer of the model. tests/design.test.ts and builder-cost.test.ts have it on.
 */
export function sandbox(env: Record<string, string> = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'ploot-builder-'))
  const template = path.join(root, 'games/templates/fps')
  mkdirSync(template, { recursive: true })
  writeFileSync(path.join(root, 'games/ENGINE.md'), '# Engine\nUse defineGame.')
  mkdirSync(path.join(root, 'games/docs'))
  writeFileSync(path.join(root, 'games/docs/models.md'), 'All about models.')
  writeFileSync(path.join(root, 'games/docs/board.md'), 'All about boards.')
  writeFileSync(path.join(template, 'TEMPLATE.md'), '# FPS template\n\nGuides: models\n')
  writeFileSync(path.join(template, 'manifest.json'), JSON.stringify(MANIFEST, null, 2))
  writeFileSync(path.join(template, 'main.js'), MAIN)
  writeFileSync(path.join(template, 'rules.js'), 'export const speed = 3\n')
  process.chdir(root)
  Object.assign(process.env, { DATA_DIR: path.join(root, 'data'), CHAIN_MODE: 'demo', AI_MODE: 'openrouter', OPENROUTER_API_KEY: 'test-key-not-real', STARTER_BUDGET_USD: '0.5', TARGET_BUDGET_USD: '100', DESIGN_FIRST: 'off', ...env })
  return root
}

export const ECONOMY: Economy = {
  ...blankEconomy(),
  items: [{ id: 'sharp-rounds', name: 'Sharp rounds', description: 'Hits harder.', price: 50_000, kind: 'unlock', effect: { key: 'damage', value: 1.25 } }],
  tiers: [{ id: 'player', name: 'Player', minHold: 0, perks: { scoreMultiplier: 1, extraLives: 0, discount: 0, unlocks: [], items: [] } }],
}

export type Reply = { status?: number; headers?: Record<string, string>; body?: unknown; sse?: unknown[]; /** Breaks the line instead of ending it. */ cut?: boolean; /** Breaks the line before anything is said. */ silent?: boolean; /** Says nothing more and keeps the line open. */ hang?: boolean }
export interface Seen { headers: IncomingMessage['headers']; body: { model: string; messages: { role: string; content: unknown }[]; max_tokens: number; tools?: unknown[]; cache_control?: unknown; prompt_cache_key?: string; session_id?: string; prompt: string; stream?: boolean; quality?: string; aspect_ratio?: string; input_references?: { image_url: { url: string } }[] } }

/** Dollars per token, as strings like the real list. */
export const PRICE = { prompt: '0.000002', completion: '0.00001', input_cache_write: '0.0000025', input_cache_read: '0.0000001' }

/** What OpenRouter says about its picture model: the shape and the prices of its answer in December 2026. */
export const SUNBURST = {
  provider_name: 'OpenAI', supports_streaming: true,
  supported_parameters: {
    aspect_ratio: { type: 'enum', values: ['1:1', '3:2', '16:9'] }, output_format: { type: 'enum', values: ['png', 'jpeg'] },
    quality: { type: 'enum', values: ['auto', 'low', 'medium', 'high', 'xhigh', 'max'] }, input_references: { type: 'range', min: 0, max: 16 },
  } as Record<string, object>,
  pricing: [{ billable: 'input_image', unit: 'token', cost_usd: 0.000008 }, { billable: 'input_text', unit: 'token', cost_usd: 0.000005 }, { billable: 'output_image', unit: 'token', cost_usd: 0.00003 }],
}

/** Scripted OpenRouter. Each request for words or for a picture takes the next reply. */
export class FakeRouter {
  chats: Seen[] = []
  /** Requests for pictures. */
  pictures: Seen[] = []
  /** The providers of every picture model. */
  painters: (typeof SUNBURST)[] = [SUNBURST]
  /** Answers every request for a picture when there is no reply for it. */
  paint: ((s: Seen) => Reply) | null = null
  replies: (Reply | ((s: Seen) => Reply))[] = []
  generations: Record<string, number> = {}
  lookups = 0
  limitRemaining: number | null = 50
  prices: Record<string, typeof PRICE & { overrides?: object[] }> = {}
  url = ''
  private server!: Server
  private n = 0

  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
        const url = new URL(req.url!, 'http://x')
        const send = (status: number, body: unknown, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
        if (url.pathname === '/models') {
          return send(200, { data: ['anthropic/claude-opus-5.6', 'openai/gpt-6.2-sol', 'anthropic/claude-haiku-5.5', 'anthropic/claude-sonnet-5.6'].map((id) => ({ id, pricing: this.prices[id] ?? PRICE, top_provider: { max_completion_tokens: 64_000 } })) })
        }
        if (url.pathname.startsWith('/images/models/')) return this.painters.length ? send(200, { id: 'x', endpoints: this.painters }) : send(404, { error: { code: 404, message: 'No such model' } })
        if (url.pathname === '/key') return send(200, { data: { limit: 100, limit_remaining: this.limitRemaining } })
        if (url.pathname === '/generation') {
          this.lookups++
          const cost = this.generations[url.searchParams.get('id')!]
          return cost === undefined ? send(404, { error: { code: 404, message: 'Not found' } }) : send(200, { data: { total_cost: cost } })
        }
        const seen: Seen = { headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString()) as Seen['body'] }
        const forPicture = url.pathname === '/images'
        ;(forPicture ? this.pictures : this.chats).push(seen)
        const next = this.replies.shift() ?? (forPicture ? this.paint : undefined)
        const r = typeof next === 'function' ? next(seen) : next
        if (!r) return send(500, { error: { code: 500, message: 'The test has no reply left' } })
        if (r.silent) return void res.destroy()
        if (!r.sse) return send(r.status ?? 200, r.body, r.headers)
        res.writeHead(200, { 'content-type': 'text/event-stream', ...r.headers })
        res.write(': OPENROUTER PROCESSING\n\n')
        for (const c of r.sse) res.write(`data: ${JSON.stringify(c)}\n\n`)
        if (r.hang) return
        if (r.cut) return void setTimeout(() => res.destroy(), 60)
        res.end('data: [DONE]\n\n')
      })
    })
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }
  stop() { this.server.closeAllConnections(); this.server.close() }

  /** A streamed reply with tool calls, split into pieces the way real ones arrive. */
  tools(calls: [string, Record<string, unknown>][], o: { cost?: number | null; id?: string; text?: string; finish?: string; tokens?: [prompt: number, completion: number] } = {}): Reply {
    const id = o.id ?? `gen-${++this.n}`
    const chunk = (delta: unknown, finish: string | null = null, extra = {}) => ({ id, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason: finish }], ...extra })
    const out: unknown[] = []
    if (o.text) out.push(chunk({ role: 'assistant', content: o.text }))
    calls.forEach(([name, args], index) => {
      const json = JSON.stringify(args)
      const half = Math.floor(json.length / 2)
      out.push(chunk({ tool_calls: [{ index, id: `${id}-c${index}`, type: 'function', function: { name, arguments: '' } }] }))
      out.push(chunk({ tool_calls: [{ index, function: { arguments: json.slice(0, half) } }] }))
      out.push(chunk({ tool_calls: [{ index, function: { arguments: json.slice(half) } }] }))
    })
    out.push(chunk({}, o.finish ?? (calls.length ? 'tool_calls' : 'stop'), { usage: { prompt_tokens: o.tokens?.[0] ?? 1000, completion_tokens: o.tokens?.[1] ?? 200, ...(o.cost === null ? {} : { cost: o.cost ?? 0.004 }) } }))
    return { sse: out }
  }
}

/** A picture the way OpenRouter streams it: the id comes at once, the picture at the end. cost null: it says nothing about the price. */
export const pictureReply = (png: Buffer, cost: number | null = 0.05, id = 'gen-img'): Reply => ({
  headers: { 'x-generation-id': id },
  sse: [{ type: 'image_generation.completed', b64_json: png.toString('base64'), media_type: 'image/png', created: 1, usage: { prompt_tokens: 1500, completion_tokens: 1372, total_tokens: 2872, ...(cost === null ? {} : { cost }) } }],
})
/** OpenRouter has the request, and then the line goes dead. */
export const pictureLost = (id = 'gen-lost'): Reply => ({ headers: { 'x-generation-id': id }, sse: [], cut: true })
/** An end without a picture. That is never billed. */
export const pictureFailed = (message: string, code: number | string = 502, id = 'gen-failed'): Reply => ({ headers: { 'x-generation-id': id }, sse: [{ type: 'error', error: { code, message } }] })

interface Order { id: string; body: { prompt: string; resolution: string; aspect_ratio: string; image_urls?: string[] }; polls: number }
type Submit = 'lose' | { status: number; body?: unknown; headers?: Record<string, string> }

/** Scripted Higgsfield. Keeps orders by idempotency key like the real one. */
export class FakeHiggsfield {
  seen: { method: string; path: string; auth: string | undefined; key: string | undefined }[] = []
  orders = new Map<string, Order>()
  price: unknown = '0.01'
  /** What the next submits do. "lose" accepts the order and drops the connection. Empty means accept and answer. */
  submits: Submit[] = []
  /** What an order says each time it is asked. The last one repeats. */
  states = ['queued', 'in_progress', 'completed']
  picture: Buffer = Buffer.alloc(0)
  /** What was put into the store. */
  uploads: Buffer[] = []
  storeWorks = true
  statusUrl = (own: string) => own
  pictureUrl = (own: string) => own
  url = ''
  private made = 0
  private server!: Server

  async start() {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = []
      req.on('data', (c: Buffer) => chunks.push(c)).on('end', () => {
        const at = req.url!
        const key = req.headers['idempotency-key'] as string | undefined
        this.seen.push({ method: req.method!, path: at, auth: req.headers.authorization, key })
        const send = (status: number, body: unknown, headers: Record<string, string> = {}) => res.writeHead(status, { 'content-type': 'application/json', ...headers }).end(JSON.stringify(body))
        if (at === '/files/picture.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(this.picture)
        if (at === '/files/generate-upload-url') return send(this.storeWorks ? 200 : 500, { upload_url: `${this.url}/store/ref`, public_url: 'https://store.test/ref.jpeg', content_type: 'image/jpeg', upload_headers: { 'Content-Type': 'image/jpeg', 'x-amz-tagging': 'retention=temporary' } })
        if (at === '/store/ref') { this.uploads.push(Buffer.concat(chunks)); return res.writeHead(200).end() }
        if (/^\/estimate\/meta\/muse-image-2\.0\/(text-to-image|edit)$/.test(at)) return send(200, { usd: this.price })
        if (/^\/meta\/muse-image-2\.0\/(text-to-image|edit)$/.test(at)) {
          const next = this.submits.shift()
          if (next && next !== 'lose') return send(next.status, next.body ?? { detail: 'No' }, next.headers)
          const order = this.orders.get(key!) ?? { id: `req-${String(++this.made).padStart(8, '0')}`, body: JSON.parse(Buffer.concat(chunks).toString()) as Order['body'], polls: 0 }
          this.orders.set(key!, order)
          if (next === 'lose') return void req.socket.destroy()
          return send(200, { status: 'queued', request_id: order.id, status_url: this.statusUrl(`${this.url}/requests/${order.id}/status`), cancel_url: `${this.url}/requests/${order.id}/cancel` })
        }
        const order = [...this.orders.values()].find((o) => at === `/requests/${o.id}/status`)
        if (!order) return send(404, { detail: 'Not found' })
        const status = this.states[Math.min(order.polls++, this.states.length - 1)]!
        send(200, { status, request_id: order.id, ...(status === 'completed' ? { images: [{ url: this.pictureUrl(`${this.url}/files/picture.png`) }] } : {}) })
      })
    })
    await new Promise<void>((r) => this.server.listen(0, '127.0.0.1', r))
    this.url = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`
  }
  reset() {
    this.seen = []; this.uploads = []; this.storeWorks = true; this.orders.clear(); this.price = '0.01'; this.submits = []
    this.states = ['queued', 'in_progress', 'completed']
    this.statusUrl = this.pictureUrl = (own) => own
  }
  /** The request id of the first order since the last reset. */
  get first() { return [...this.orders.values()][0]!.id }
  sent(path: string) { return this.seen.filter((r) => r.path.startsWith(path)) }
  stop() { this.server.closeAllConnections(); this.server.close() }
}
