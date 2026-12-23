import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import { ECONOMY, FakeRouter, sandbox, type Seen } from './builder-helpers'

// Play money must not pay for more real AI than the operator allowed, whoever asks and however many at once.

sandbox({ DEMO_AI_LIMIT_USD: '1' })
const D = await import('../src/lib/server/db')
const L = await import('../src/lib/server/ledger')
const O = await import('../src/lib/server/ai/openrouter')
const J = await import('../src/lib/server/ai/jobs')
const { env } = await import('../src/lib/server/env')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => {
  router.chats = []; router.replies = []
  for (const t of ['kv', 'ledger', 'jobs', 'events', 'games']) D.run(`DELETE FROM ${t}`)
  Object.assign(env(), { DEMO_AI_LIMIT_USD: 1, CHAIN_MODE: 'demo' })
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, economy, creator, treasury, target_usd, version_n, created_at)
         VALUES('g','g','live','A shooter','fps','claude','G','GG','','/x.webp',?,'c','t',100000000,1,1)`, JSON.stringify(ECONOMY))
})
const ask = (o: Partial<Parameters<typeof O.chat>[0]> = {}) =>
  O.chat({ model: 'anthropic/claude-haiku-5.5', messages: [{ role: 'user', content: 'hi' }], maxTokens: 2000, budgetUsd: () => 9, onCharge: () => {}, ...o })
const spent = (usd: number) => L.recordSpend('g', null, `r-${Math.random()}`, usd, 'test')
const events = (type: string) => D.all<{ message: string }>('SELECT message FROM events WHERE type = ?', type)
/** Costs all it was allowed to: the price table says 10 dollars per million output tokens. */
const greedy = (seen: Seen) => router.tools([], { text: 'ok', cost: seen.body.max_tokens * 0.00001 + 0.002 })

test('builds, planner and covers count together. Play spending of the demo builder does not', async () => {
  spent(0.5)
  L.recordSpend('g', null, 'demo-job1', 40, 'Demo builder, no real charge')
  router.replies = [router.tools([], { text: 'ok', cost: 0.25 })]
  await ask() // nobody's game, like the planner
  expect(O.siteSpendUsd()).toBeCloseTo(0.75, 6)
  router.replies = [router.tools([], { text: 'ok', cost: 0.1 })]
  await ask({ onCharge: (id, usd) => L.recordSpend('g', null, id, usd, 'cover') })
  expect(O.siteSpendUsd()).toBeCloseTo(0.85, 6)
})

test('at the limit nothing is sent, jobs wait, and the message says what to change', async () => {
  J.createJob({ gameId: 'g', kind: 'milestone', milestone: 'core', budget: 9_000_000 })
  spent(0.99)
  await expect(O.requireCredit()).rejects.toBeInstanceOf(O.AiPausedError)
  await expect(ask()).rejects.toThrow('raise DEMO_AI_LIMIT_USD')
  expect(router.chats).toHaveLength(0)
  expect(O.aiPaused()!.reason).toBe('The site has used $0.99 of the $1.00 it may spend on real AI in demo mode. To go on, raise DEMO_AI_LIMIT_USD in .env.local and restart.')
  // Tried again every five minutes, told once.
  for (let i = 0; i < 3; i++) { D.kvSet('ai.pause', { ...O.aiPaused()!, retryAt: 1 }); await expect(O.requireCredit()).rejects.toThrow() }
  expect(events('ai_paused')).toHaveLength(1)
  // A restart with a higher limit goes on at once.
  env().DEMO_AI_LIMIT_USD = 3
  await O.requireCredit()
  expect(events('ai_resumed')).toHaveLength(1)
  router.replies = [router.tools([], { text: 'ok' })]
  await ask()
})

test('a long reply is cut to what the limit still covers', async () => {
  spent(0.9)
  router.replies = [greedy]
  await ask({ maxTokens: 60_000 })
  expect(router.chats[0]!.body.max_tokens).toBeLessThan(10_000)
  expect(O.siteSpendUsd()).toBeLessThanOrEqual(1)
})

test('many requests at the same moment cannot pass the limit together', async () => {
  spent(0.6)
  router.replies = Array.from({ length: 40 }, () => greedy)
  const done = await Promise.allSettled(Array.from({ length: 12 }, () => ask({ maxTokens: 9_000, minTokens: 1_000 })))
  expect(done.filter((d) => d.status === 'fulfilled').length).toBeGreaterThan(2)
  for (const d of done) if (d.status === 'rejected') expect(d.reason).toBeInstanceOf(O.AiPausedError)
  expect(O.siteSpendUsd()).toBeLessThanOrEqual(1)
  expect(O.siteSpendUsd()).toBeGreaterThan(0.95)
  expect(D.kvGet('ai.holds')).toEqual({})
})

test('coins with real money have no such limit', async () => {
  env().CHAIN_MODE = 'devnet'
  spent(50)
  router.replies = [router.tools([], { text: 'ok' })]
  await ask()
  expect(O.siteRoom().left).toBe(Infinity)
})

test('a key that used up its own cap pauses like an empty balance', async () => {
  router.replies = [{ status: 403, body: { error: { code: 403, message: 'Key limit exceeded', metadata: { limit_source: 'openrouter_key_limit' } } } }]
  await expect(ask()).rejects.toBeInstanceOf(O.AiPausedError)
  D.run('DELETE FROM kv')
  router.replies = [{ status: 403, body: { error: { code: 403, message: 'Moderated' } } }]
  await expect(ask()).rejects.toBeInstanceOf(O.RequestError)
})
