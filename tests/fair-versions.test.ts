import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test, vi } from 'vitest'
import { fairKit } from './fair-kit'
import { wallet } from './kit'

// Every version that goes live is tried once: do its runs come out the same twice? The browser is a stand-in here,
// scripts/fair-check.ts and scripts/again-check.ts use a real one.

const k = await fairKit('versions')
const { testVersions } = await import('../src/lib/server/fair/own-test')
const { versionDir } = await import('../src/lib/server/ai/versions')
const { PlaytestUnavailable } = await import('../src/lib/server/ai/stage')
type Test = NonNullable<Parameters<typeof testVersions>[1]>

const code = (id: string, text: string) => writeFileSync(path.join(versionDir(id, k.row(id).version_n!), 'main.js'), text)
const known = (id: string) => k.all<{ n: number; same: number | null; why: string | null; tries: number }>('SELECT n, same, why, tries FROM fair_versions WHERE game_id = ? ORDER BY n', id)
const bugs = (id: string) => k.all<{ status: string; message: string; detail: string }>('SELECT status, message, detail FROM bugs WHERE game_id = ?', id)
const says = (r: Awaited<ReturnType<Test>>) => vi.fn<Test>(async () => r)
/** Until nothing is left to test. */
const all = async (t: Test) => { while (await testVersions(undefined, t)); }

test('a version is tried once, and one that differs is live, by hand, and a bug for the AI', async () => {
  k.on()
  await all(says({ same: true }))
  const g = await k.game({}, { buyers: [wallet()] })
  code(g.id, 'one')
  const good = says({ same: true })
  await all(good)
  expect(good).toHaveBeenCalledTimes(1)
  expect(known(g.id)).toMatchObject([{ same: 1, why: null }])
  expect(k.view.isByHand(g.id, k.row(g.id).version_n!)).toBe(false)

  k.publish(g.id, {}, 'two')
  await all(says({ same: false, why: 'Run 1 gave 5 points, and 7 when it was played again.' }))
  const n = k.row(g.id).version_n!
  expect(k.row(g.id).status).toBe('live')
  expect(k.view.isByHand(g.id, n)).toBe(true)
  expect(bugs(g.id)).toMatchObject([{ status: 'open', message: 'Runs of this game do not come out the same when we play them again' }])
  expect(bugs(g.id)[0]!.detail).toContain('Run 1 gave 5 points, and 7')

  // The same files again need no browser, in this game or in another one.
  const other = await k.game({}, { buyers: [wallet()] })
  code(other.id, 'two')
  const again = says({ same: true })
  await all(again)
  expect(again).not.toHaveBeenCalled()
  expect(known(other.id)).toMatchObject([{ same: 0 }])
})

test('what the playtest of a build found out is not asked again', async () => {
  const [a, b] = [await k.game({}, { buyers: [wallet()] }), await k.game({}, { buyers: [wallet()] })]
  code(a.id, 'three'); code(b.id, 'four')
  k.run('UPDATE versions SET playtest = ? WHERE game_id = ?', JSON.stringify({ ok: true, again: { same: true, runs: 2, other: 0 } }), a.id)
  k.run('UPDATE versions SET playtest = ? WHERE game_id = ?', JSON.stringify({ ok: true, again: { same: false, runs: 4, other: 3, why: 'The score was 3, and 4 the second time.' } }), b.id)
  const t = says({ same: true })
  await all(t)
  expect(t).not.toHaveBeenCalled()
  expect([known(a.id)[0]!.same, known(b.id)[0]!.same]).toEqual([1, 0])
  expect(bugs(a.id)).toEqual([])
  expect(bugs(b.id)).toHaveLength(1)
})

test('a machine without a browser says nothing about a game, and tries again three times at most', async () => {
  const g = await k.game({}, { buyers: [wallet()] })
  code(g.id, 'five')
  const none = vi.fn<Test>(async () => { throw new PlaytestUnavailable('No browser') })
  for (let i = 0; i < 6; i++) { await all(none); k.pass(61 * 60_000) }
  expect(none).toHaveBeenCalledTimes(3)
  expect(known(g.id)).toMatchObject([{ same: null, why: 'No browser' }])
  expect(k.view.isByHand(g.id, k.row(g.id).version_n!)).toBe(false)
  expect(bugs(g.id)).toEqual([])
})
