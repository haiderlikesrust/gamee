import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Terms } from '../src/lib/rules'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'

// The way from the page to a rule: what is asked for free, when a model may help,
// and that nothing it says can put something into a rule that the game does not have.

const root = sandbox({ SITE_URL: 'http://localhost:3101' })
const moments = [{ key: 'boss-beaten', label: 'a boss is beaten' }, { key: 'headshot', label: 'an enemy is beaten with a headshot' }]
writeFileSync(path.join(root, 'games/templates/fps/manifest.json'), JSON.stringify({ ...MANIFEST, moments }))

const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const auth = await import('../src/lib/server/auth')
const { blankEconomy } = await import('../src/lib/rules')
const { ruleFrom } = await import('../src/lib/server/ai/read/model')
const { POST } = await import('../src/app/api/rules/read/route')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => { router.stop(); D.db().close() })
beforeEach(() => { router.chats = []; router.replies = [] })

const WALLET = 'So11111111111111111111111111111111111111112'
let signedIn: string | null = null
vi.spyOn(auth, 'sessionWallet').mockImplementation(() => signedIn)
async function ask(body: object) {
  const res = await POST(new Request('http://localhost:3101/api/rules/read', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3101' } }), { params: Promise.resolve({}) })
  return { status: res.status, body: await res.json() as { rule: { id: string; when: object; then: object[] } | null; sentence: string; words: boolean; problem: string | null; error?: string } }
}
const empty = { is_rule: true, when: { on: 'start', key: '', number: 0, words: '' }, tier: '', group: '', then: [{ do: 'points', number: 100, seconds: 0, text: '' }], limit: { times: 1, per: 'run' } }
const answer = (a: object) => router.tools([], { text: JSON.stringify({ ...empty, ...a }), cost: 0.0004 })

describe('POST /api/rules/read', () => {
  test('answers from the words, for a template, with names the page has not saved yet', async () => {
    const tiers = [{ id: 'everyone', name: 'Everyone' }, { id: 'vip', name: 'Captain' }]
    const r = await ask({ text: 'Captains get 5k coins once a day when they beat a boss', template: 'fps', symbol: 'moss', economy: { items: [], tiers, groups: [] } })
    expect(r.body).toMatchObject({ sentence: 'When a boss is beaten, Captains get up to 5,000 MOSS, once a day.', words: false, problem: null })
    expect(router.chats).toHaveLength(0)
  })
  test('refuses what is no question', async () => {
    expect((await ask({ text: 'when a run starts, 5 points' })).body.error).toMatch(/which game or template/)
    expect((await ask({ text: 'x', template: 'fps' })).status).toBe(400)
    expect((await ask({ text: 'a'.repeat(301), template: 'fps' })).status).toBe(400)
    expect((await ask({ text: 'when a run starts, 5 points', slug: 'nothing-here' })).status).toBe(404)
  })
  test('a model is only asked for a finished line of a signed-in creator that the words left open', async () => {
    const text = 'if you put the boss to sleep for good, a hundred points'
    signedIn = null
    expect((await ask({ text, template: 'fps', final: true })).body.words).toBe(true)
    signedIn = WALLET
    expect((await ask({ text, template: 'fps' })).body.words).toBe(true)
    expect((await ask({ text: 'when the boss is beaten, 100 points', template: 'fps', final: true })).body.words).toBe(false)
    expect(router.chats).toHaveLength(0)
    router.replies = [answer({ when: { on: 'moment', key: 'boss-beaten', number: 1, words: '' } })]
    const one = await ask({ text, template: 'fps', final: true }), two = await ask({ text, template: 'fps', final: true })
    expect(one.body).toMatchObject({ sentence: 'When a boss is beaten, everyone gets 100 points, once a run.', words: false })
    // Paid once, and still a rule of its own.
    expect(router.chats).toHaveLength(1)
    expect(two.body.rule!.id).not.toBe(one.body.rule!.id)
    expect(JSON.stringify(router.chats[0]!.body.messages[1])).toContain('<sentence>')
  })
  test('a wrong answer is sent back once, and then the words count', async () => {
    signedIn = WALLET
    const bad = answer({ when: { on: 'moment', key: 'wallet-drained', number: 1, words: '' } })
    router.replies = [bad, bad]
    const r = await ask({ text: 'when all the lamps go out, 10 points', template: 'fps', final: true })
    expect(router.chats).toHaveLength(2)
    expect(r.body).toMatchObject({ words: true, rule: { when: { on: 'words', text: 'all the lamps go out' }, then: [{ do: 'points', points: 10 }] } })
  })
  test('no model in the demo', async () => {
    signedIn = WALLET
    const { env } = await import('../src/lib/server/env')
    const before = env().AI_MODE
    ;(env() as { AI_MODE: string }).AI_MODE = 'demo'
    try { expect((await ask({ text: 'when the lamps go out again, 10 points', template: 'fps', final: true })).body.words).toBe(true) } finally { (env() as { AI_MODE: string }).AI_MODE = before }
    expect(router.chats).toHaveLength(0)
  })
})

test('an answer of a model names nothing the game does not have', () => {
  const g: Terms = { symbol: 'MOSS', economy: blankEconomy(), moments }
  const from = (a: object) => ruleFrom({ ...empty, ...a }, g, 'r')
  expect(from({})).toMatchObject({ ok: { when: { on: 'start' }, then: [{ do: 'points', points: 100 }] } })
  expect(from({ then: [{ do: 'look', number: 0, seconds: 0, text: 'night, rain' }, { do: 'speed', number: 1.5, seconds: 10, text: '' }] })).toMatchObject({ ok: { then: [{ do: 'look', time: 'night', weather: 'rain' }, { do: 'boost', what: 'speed', times: 1.5, seconds: 10 }] } })
  expect(from({ is_rule: false })).toEqual({ ok: null })
  for (const a of [{ tier: 'admin' }, { group: 'team' }, { then: [{ do: 'item', number: 0, seconds: 0, text: 'free-money' }] }, { then: [{ do: 'coins', number: 5, seconds: 0, text: '' }] }, { then: [] }, { then: null }, { when: { on: 'streak', key: '', number: 3, words: '' } }]) expect(from(a), JSON.stringify(a)).toHaveProperty('problems')
  for (const raw of [null, 5, 'rule', [], {}]) expect(ruleFrom(raw, g, 'r')).not.toHaveProperty('ok.when')
})
