import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import type { Ask } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'
import type { GamePlan } from '../src/lib/types'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'
import { browser, mount } from './hooks'

// The create page when words are not enough: other languages, somebody who signs in later, a model that is down, a
// description that is too long, and people who want to keep the page busy for everybody.

vi.mock('react', async (o) => ({ ...(await o<object>()), ...(await import('./hooks')).react }))
vi.mock('../src/components/wallet', async (o) => ({ ...(await o<object>()), useWallet: () => who }))
const who = { session: null as { wallet: string } | null, signIn: async () => 'me' }

const root = sandbox({ SITE_URL: 'http://localhost:3101' })
for (const id of ['fps', 'racer', 'runner']) {
  const at = path.join(root, 'games/templates', id)
  mkdirSync(at, { recursive: true })
  writeFileSync(path.join(at, 'main.js'), 'export default {}')
  writeFileSync(path.join(at, 'TEMPLATE.md'), '# Guide')
  writeFileSync(path.join(at, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id }))
}
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const auth = await import('../src/lib/server/auth')
const { cannotIn } = await import('../src/lib/server/ai/ask/can')
const { wishesIn, sayAgain } = await import('../src/lib/server/ai/ask/wishes')
const { shopFromWords } = await import('../src/lib/server/ai/plan-economy')
const { POST: plan } = await import('../src/app/api/plan/route')
const { POST: ask } = await import('../src/app/api/ask/route')
const { POST: rules } = await import('../src/app/api/rules/read/route')
const { usePlan } = await import('../src/app/create/plan')
const { useTalk } = await import('../src/app/create/use-talk')
const { finish, promptParts, blankForm } = await import('../src/app/create/form')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; router.replies = []; who.session = null; for (const t of ['asks', 'rate_limits', 'kv', 'plans']) D.run(`DELETE FROM ${t}`) })

const ME = '7'.repeat(43)
const from = (route: typeof plan, at: string, address: string, wallet?: string) => async (body: object) => {
  const r = await route(new Request(`http://localhost:3101/api/${at}`, { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3101', 'content-type': 'application/json', 'x-forwarded-for': address, ...(wallet && { cookie: auth.sessionCookie(wallet).split(';')[0]! }) } }), { params: Promise.resolve({}) })
  return { status: r.status, body: await r.json() as { plan: GamePlan; ask: Ask; error?: string } }
}
const JAPANESE = '夜の工場でロボットと戦う。毎回ちがう部屋に入り、最後に大きな敵が出てくる。'
const shop = shopFromWords('x', 'fps')
/** What the planner model says. */
const planned = () => router.tools([], { text: JSON.stringify({ template: 'fps', fit: 'good', items: shop.items.slice(0, 5), tiers: shop.tiers.slice(0, 4) }), cost: 0.004 })

describe('limits', () => {
  test('others cannot use up what the words answer for free', async () => {
    const routes = [[plan, 'plan', { prompt: 'A racing game at night' }], [ask, 'ask', { prompt: 'A racing game at night' }], [rules, 'rules/read', { text: 'Every win pays 50 coins', template: 'racer' }]] as const
    for (const [route, at, body] of routes) {
      expect((await from(route as typeof plan, at, '9.9.9.1')(body)).status).toBe(200)
      D.run('UPDATE rate_limits SET count = 1000000')
      expect((await from(route as typeof plan, at, '9.9.9.1')(body)).status).toBe(429)
      expect([at, (await from(route as typeof plan, at, '9.9.9.2')(body)).status]).toEqual([at, 200])
    }
  })

  test('whoever asked the model too often gets the answer from the words and no error', async () => {
    const mine = from(plan, 'plan', '9.9.9.3', ME)
    for (let i = 0; i < 10; i++) { router.replies = [planned()]; expect((await mine({ prompt: `${JAPANESE} ${i}`, final: true })).body.plan.ours).toBe(true) }
    const calls = router.chats.length
    expect(await mine({ prompt: `${JAPANESE} 11`, final: true })).toMatchObject({ status: 200, body: { plan: { ours: false } } })
    expect(router.chats).toHaveLength(calls)
  })

  test('a list of a thousand commas is read once and in sixty parts', () => {
    const text = Array.from({ length: 300 }, (_, i) => `go left ${i}`).join(', ')
    expect(wishesIn(text, Infinity)).toHaveLength(60)
    expect(wishesIn(Array.from({ length: 300 }, (_, i) => `go left ${i}a`).join(". "), Infinity)).toHaveLength(60)
    // No word is lost.
    expect(sayAgain(text)).toContain('go left 299')
    // The same words give the very same answer, which is what makes a dozen looks cost as much as one.
    expect(cannotIn('A shooter with friends')[0]).toBe(cannotIn('A shooter with friends')[0])
    const mine = cannotIn('A shooter with friends')
    mine.length = 0
    expect(cannotIn('A shooter with friends')).toHaveLength(1)
  })
})

describe('a language that our words do not cover', () => {
  test('nobody is asked for another sentence: the AI has to read it, and then it is understood', async () => {
    const open = (await from(ask, 'ask', '9.9.9.4')({ prompt: JAPANESE })).body.ask
    expect(open.missing).toMatchObject({ why: 'nothing', unread: true })
    expect(openIn(open, {})).toMatchObject([{ short: 'The AI has not read it yet.', text: expect.stringContaining('Let the AI read it, or pick the game it should start from.') }])
    // Nonsense stays nonsense, and nobody has to sign in for it.
    expect((await from(ask, 'ask', '9.9.9.4')({ prompt: 'asdf asdf asdf' })).body.ask.missing).toEqual({ why: 'nothing', wish: '', says: expect.any(String), close: expect.any(Array) })
    // The model is down.
    router.replies = [{ status: 500, body: {} }, { status: 500, body: {} }, { status: 500, body: {} }, { status: 500, body: {} }]
    await from(plan, 'plan', '9.9.9.4', ME)({ prompt: JAPANESE, final: true })
    expect((await from(ask, 'ask', '9.9.9.4', ME)({ prompt: JAPANESE, quick: true })).body.ask.missing).toMatchObject({ unread: true })
    router.replies = [planned()]
    await from(plan, 'plan', '9.9.9.4', ME)({ prompt: JAPANESE, final: true })
    expect((await from(ask, 'ask', '9.9.9.4')({ prompt: JAPANESE })).body.ask.missing).toBeUndefined()
  })
})

describe('on the page', () => {
  const asked: { path: string; body: { final?: boolean; template?: string; prompt: string } }[] = []
  let broken: string | null = null
  function open(prompt: string) {
    const own = browser().tab()
    vi.stubGlobal('localStorage', own.localStorage)
    vi.stubGlobal('window', own.window)
    asked.length = 0
    broken = null
    vi.stubGlobal('fetch', async (at: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as (typeof asked)[number]['body']
      asked.push({ path: at, body })
      if (broken === at) return new Response('{"error":"No."}', { status: 500 })
      const signed = !!who.session
      const missing = signed && router.replies.length ? undefined : { why: 'nothing', wish: '', says: 'We cannot tell.', close: ['fps'], unread: true }
      return new Response(JSON.stringify(at === '/api/plan' ? { plan: { template: 'fps', fit: 'loose', dials: [] } } : { ask: { kind: 'other', understood: 'x', game: 'x', must: [], never: [], notes: [], questions: [], offers: [], coins: [], settled: [], loose: [], by: 'words', ...(missing && { missing }) } }))
    })
    const about = { name: '', description: '', wishes: [], rules: [] }
    return mount(() => { const p = usePlan(prompt); return { plan: p, talk: useTalk({ prompt, start: undefined, about, loaded: true, plan: p, ai: true }) } })
  }

  test('somebody who signs in on the same page has it read again, and a model that was down is asked again', async () => {
    const page = open(JAPANESE)
    await page.settle(20)
    expect(asked.filter((a) => a.path === '/api/plan' && a.body.final)).toHaveLength(1)
    expect(page.current.talk.view).toMatchObject({ signIn: expect.any(Function), talk: { ask: { missing: { unread: true } } } })
    who.session = { wallet: ME }
    // Something else on the page changes, as it does after a login.
    page.current.talk.view.set({ ...page.current.talk.view.talk! })
    await page.settle(20)
    expect(asked.filter((a) => a.path === '/api/plan' && a.body.final)).toHaveLength(2)
    expect(page.current.talk.view.signIn).toBeNull()
    router.replies = [planned()]
    page.current.talk.view.retry()
    await page.settle(20)
    expect(asked.filter((a) => a.path === '/api/plan' && a.body.final)).toHaveLength(3)
    expect(page.current.talk.view.talk!.ask.missing).toBeUndefined()
    page.unmount()
  })

  test('without a plan the questions come all the same', async () => {
    const page = open('A racing game at night')
    broken = '/api/plan'
    await page.settle(20)
    expect(asked.map((a) => a.path)).toContain('/api/ask')
    expect(page.current.talk.view).toMatchObject({ failed: false, talk: { ask: { by: 'words' } } })
    page.unmount()
    vi.unstubAllGlobals()
  })

  test('a description that is too long says what does not count, and the launch still goes', () => {
    const long = `${'A racing game through the desert. '.repeat(70)}The end is a dragon.`
    const { used, rest } = promptParts(long)
    expect(used.length).toBeLessThanOrEqual(2000)
    expect(rest).toMatch(/The end is a dragon\.$/)
    expect(`${used} ${rest}`).toBe(long)
    expect(promptParts(` ${'x'.repeat(2000)} `)).toEqual({ used: 'x'.repeat(2000), rest: '' })
    expect(promptParts('夜'.repeat(2100))).toEqual({ used: '夜'.repeat(2000), rest: '夜'.repeat(100) })
    const config = { higgsfield: true, plugins: {} } as never
    expect(finish({ ...blankForm('Mall Watch', 'MALL'), logo: '/uploads/0123456789abcdef.webp', prompt: long }, config, []).draft.prompt).toBe(used)
  })
})
