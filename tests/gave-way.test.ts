import { expect, test, vi } from 'vitest'
import { fairKit } from './fair-kit'
import { wallet } from './kit'

// A test that made room for the first version of a new coin says nothing about its own game. It is done again later, as if it
// had never begun: nothing is written down, and it is no try that failed.

const film = vi.hoisted(() => ({ fails: null as Error | null }))
vi.mock('../src/lib/server/fair/film', async (original) => ({ ...(await original<typeof import('../src/lib/server/fair/film')>()), filmVisit: async () => { throw film.fails } }))

const k = await fairKit('gave-way')
const { GaveWay } = await import('../src/lib/server/ai/stage')
const { testVersions } = await import('../src/lib/server/fair/own-test')
const { get } = await import('../src/lib/server/db')

test('the test whether a run comes out the same leaves no trace when it gave way, and says so when no browser opened', async () => {
  k.on()
  const g = await k.game({}, { buyers: [wallet()] }), noted = () => get<{ same: number | null; tries: number }>('SELECT same, tries FROM fair_versions WHERE game_id = ?', g.id)
  film.fails = new GaveWay('The first version of a new coin needed the browser.')
  expect(await testVersions()).toBeNull()
  expect(noted()).toBeUndefined()
  film.fails = new Error('No browser opens here.')
  expect(await testVersions()).toMatch(/could not be tested\. No browser opens here\./)
  expect(noted()).toMatchObject({ same: null })
})
