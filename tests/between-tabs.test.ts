import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Ready } from '../src/app/create/form'
import { browser, mount } from './hooks'

// The launch on the create page: what it writes down before the wallet opens, and what a second tab hears.

const w = vi.hoisted(() => ({ send: async (): Promise<string> => 'sig' }))
vi.mock('react', async (o) => ({ ...(await o<object>()), ...(await import('./hooks')).react }))
vi.mock('../src/components/wallet', async (o) => ({ ...(await o<object>()), useWallet: () => wallet }))
vi.mock('../src/components/ui', async (o) => ({ ...(await o<object>()), useToast: () => toast }))
const toast = vi.fn()
const signIn = async () => 'me'
const wallet = { signIn, send: () => w.send(), isDemo: false }

const { useLaunch } = await import('../src/app/create/launch')
const { useWords } = await import('../src/app/g/[slug]/studio/use-words')
const { walletError, WalletCancelled } = await import('../src/components/wallet')

const PENDING = 'ploot:pending-launch'
let shared = browser()
const asked: { path: string; body: Record<string, unknown> }[] = []
/** What the server says, by path. A number is an error. */
let says: Record<string, () => object | number> = {}
beforeEach(() => {
  shared = browser()
  asked.length = 0
  toast.mockClear()
  says = { '/api/launch/prepare': () => ({ gameId: 'g1', mint: 'mint1', signable: { kind: 'transaction', base64: '', intent: 'i' } }), '/api/launch/confirm': () => ({ mint: 'mint1' }) }
  vi.stubGlobal('fetch', async (path: string, init: RequestInit) => {
    asked.push({ path, body: JSON.parse(String(init.body)) as Record<string, unknown> })
    const a = says[path]!()
    return new Response(JSON.stringify(typeof a === 'number' ? { error: 'No.', code: 'x' } : a), { status: typeof a === 'number' ? a : 200 })
  })
})
afterEach(() => { vi.unstubAllGlobals() })
/** A tab with the create page. Only one of them does something at a time, so the globals are those of that tab. */
function open(name = 'Mall Watch') {
  const own = shared.tab(), done = vi.fn(), mine = (n: string) => n === name
  const use = () => { vi.stubGlobal('localStorage', own.localStorage); vi.stubGlobal('window', own.window) }
  use()
  const page = mount(() => useLaunch(done, mine))
  const launch = async (draft: object = { name }) => { use(); await page.current.launch(async () => ({ draft, firstBuy: 0n }) as unknown as Ready); await page.settle() }
  return { page, done, launch, use }
}
const kept = () => JSON.parse(shared.kept.get(PENDING) ?? 'null') as { signature?: string; gameId: string } | null

test('the studio reads the description again, without a model, and leaves out what can no longer be', async () => {
  const boss = { id: 'a', when: { on: 'words', text: 'the boss is beaten' } }, lap = { id: 'b', when: { on: 'moment', key: 'lap', nth: 1 } }, gone = { id: 'c', when: { on: 'moment', key: 'drift', nth: 1 } }
  says['/api/plan'] = () => ({ plan: { said: [boss, lap, gone], notes: { a: 'Once a day at most.' }, open: [{ key: 'lap' }, { key: 'drift' }], timed: { contests: [{ id: 'day' }], events: [{ name: 'An hour after the launch' }] } } })
  const page = mount(() => useWords('Whoever beats the boss gets 500 coins.', [{ key: 'lap' }]))
  expect(page.current).toEqual({ said: [], notes: {}, open: [], timed: { contests: [], events: [] } })
  await page.settle()
  expect(asked).toEqual([{ path: '/api/plan', body: { prompt: 'Whoever beats the boss gets 500 coins.' } }])
  // The AI took drifting out of the game, and an hour after the launch is long over.
  expect(page.current).toEqual({ said: [boss, lap], notes: { a: 'Once a day at most.' }, open: [{ key: 'lap' }], timed: { contests: [{ id: 'day' }], events: [] } })
  // No answer is no reason for an error, and a coin that was found again without its words asks nothing.
  asked.length = 0
  says['/api/plan'] = () => 500
  const [none, empty] = [mount(() => useWords('Another prompt.', [])), mount(() => useWords('', []))]
  await none.settle()
  expect([none.current.said, empty.current.said, asked.length]).toEqual([[], [], 1])
})

test('it is written down before the wallet opens, and forgotten only when they really said no', async () => {
  const tab = open()
  let during: ReturnType<typeof kept> = null
  w.send = async () => { during = kept(); throw walletError(new Error('Popup closed'), true) }
  await tab.launch()
  expect(during).toMatchObject({ gameId: 'g1', mint: 'mint1' })
  expect(tab.page.current.state!.error).toBe('Your wallet was closed before it answered, so we do not know whether you signed. Look into your wallet first. If you did sign, trying again finds that coin and makes no second one.')
  expect(kept()).toMatchObject({ gameId: 'g1' })
  w.send = async () => { throw walletError(new Error('User rejected the request')) }
  await tab.launch()
  expect(tab.page.current.state!.error).toBe('You declined in your wallet. Nothing was launched and nothing was spent.')
  expect(kept()).toBeNull()
  // A window that is closed while only signing a message moves nothing.
  expect(walletError(new Error('Popup closed'))).toBeInstanceOf(WalletCancelled)
})

test('the draft was changed after a launch that may have been signed: that one is looked up first', async () => {
  const tab = open()
  w.send = async () => { throw new Error('No answer') }
  await tab.launch()
  asked.length = 0
  // It did land.
  await tab.launch({ name: 'Mall Watch 2' })
  expect(asked.map((a) => a.path)).toEqual(['/api/launch/confirm'])
  expect(asked[0]!.body).toEqual({ gameId: 'g1' })
  expect(tab.page.current.state).toMatchObject({ step: 'done', live: { mint: 'mint1', name: 'Mall Watch' } })

  const other = open()
  await other.launch()
  asked.length = 0
  says['/api/launch/confirm'] = () => 404
  w.send = async () => 'sig'
  await other.launch({ name: 'Mall Watch 2' })
  expect(asked.map((a) => a.path)).toEqual(['/api/launch/confirm', '/api/launch/prepare', '/api/launch/confirm'])
})

test('the server says that it is live already: nothing to sign', async () => {
  const tab = open()
  w.send = vi.fn(async () => 'sig')
  says['/api/launch/prepare'] = () => ({ gameId: 'g1', mint: 'mint1', signable: { kind: 'demo', intent: 'i' }, live: true })
  await tab.launch()
  expect(w.send).not.toHaveBeenCalled()
  expect(tab.page.current.state).toMatchObject({ step: 'done', live: { mint: 'mint1' } })
})

test('a second tab with the same draft hears of the launch, and one with another draft goes on', async () => {
  const [one, two, other] = [open(), open(), open('Fog Racer')]
  w.send = async () => 'sig'
  await one.launch()
  await two.page.settle()
  expect(one.page.current.state).toMatchObject({ step: 'done', live: { name: 'Mall Watch' } })
  expect(two.page.current.state).toMatchObject({ step: 'done', live: { mint: 'mint1', name: 'Mall Watch', elsewhere: true } })
  expect(two.done).toHaveBeenCalledOnce()
  expect([other.page.current.state, other.page.current.unfinished]).toEqual([null, null])
  expect(other.done).not.toHaveBeenCalled()
})

test('one that is signed and not confirmed yet is checked by the second tab, and not launched again', async () => {
  const [one, two] = [open(), open()]
  w.send = async () => 'sig'
  says['/api/launch/confirm'] = () => 409
  await one.launch()
  await two.page.settle()
  expect(two.page.current.unfinished).toMatchObject({ signature: 'sig' })
  asked.length = 0
  await two.launch()
  expect(asked.map((a) => [a.path, a.body.signature])).toEqual([['/api/launch/confirm', 'sig']])
})
