import sharp from 'sharp'
import { beforeEach, expect, test, vi } from 'vitest'
import { ECONOMY, sandbox } from './builder-helpers'

// Which games get a picture of their own, and when. The browser is pretend here:
// scripts/make-covers.ts shows the real one.

sandbox({ AI_MODE: 'demo' })
const stage = vi.hoisted(() => ({ shots: [] as (Buffer | Error)[], taken: 0 }))
vi.mock('../src/lib/server/ai/stage', async (original) => ({
  ...(await original<typeof import('../src/lib/server/ai/stage')>()),
  onStage: async () => { stage.taken++; const s = stage.shots.shift(); if (!s || s instanceof Error) throw s ?? new Error('No picture left'); return s },
}))
vi.spyOn(console, 'error').mockImplementation(() => {})
const D = await import('../src/lib/server/db')
const C = await import('../src/lib/server/ai/cover')

const shot = (background: string) => sharp({ create: { width: 1920, height: 1080, channels: 3, background } }).png().toBuffer()
let n = 0
function game(o: { cover?: string | null; template?: string } = {}) {
  const id = `c${++n}`
  D.run(`INSERT INTO games(id, slug, status, prompt, template, builder, name, symbol, description, logo, cover, economy, creator, treasury, target_usd, created_at, launched_at, version_n)
         VALUES(?,?,'live','p',?,'claude','N','SYM','','/x.webp',?,?,'c','t',1,1,?,1)`, id, id, o.template ?? 'fps', o.cover ?? null, JSON.stringify(ECONOMY), n)
  return id
}
const cover = (id: string) => D.get<{ cover: string | null }>('SELECT cover FROM games WHERE id = ?', id)!.cover
beforeEach(() => { D.run('DELETE FROM games'); stage.shots = []; stage.taken = 0 })

test('a game without a picture gets one, and a newer version a newer one', async () => {
  const id = game()
  stage.shots = [await shot('#336699')]
  await C.coverSweep()
  const first = cover(id)
  expect(first).toMatch(/\.webp$/)
  // The same version is not looked at again.
  await C.coverSweep()
  expect(stage.taken).toBe(1)
  D.run('UPDATE games SET version_n = 2 WHERE id = ?', id)
  stage.shots = [await shot('#996633')]
  await C.coverSweep()
  expect(cover(id)).not.toBe(first)
})

test('a picture made by an AI is never replaced', async () => {
  const id = game({ cover: '/uploads/painted.webp' })
  expect(C.withoutCover(true)).toEqual([])
  expect(await C.paintCover(id)).toBeNull()
  // Also when it comes while ours is being taken.
  const other = game()
  stage.shots = [await shot('#336699')]
  const work = C.paintCover(other)
  D.run("UPDATE games SET cover = '/uploads/ai.webp' WHERE id = ?", other)
  await work
  expect([cover(id), cover(other), stage.taken]).toEqual(['/uploads/painted.webp', '/uploads/ai.webp', 1])
  D.run('UPDATE games SET version_n = 2 WHERE id = ?', other)
  expect(C.withoutCover()).toEqual([])
})

test('two games that look alike do not share a picture', async () => {
  const [a, b, far] = [game(), game(), game({ template: 'racer' })]
  stage.shots = [await shot('#336699'), await shot('#35679a'), await shot('#cc8844'), await shot('#336699')]
  await C.paintCover(a); await C.paintCover(b)
  expect(stage.taken).toBe(3)
  await C.paintCover(far)
  expect(stage.taken).toBe(4)
  expect(new Set([cover(a), cover(b)]).size).toBe(2)
})

test('a game that shows nothing stays without a picture, and is not tried again and again', async () => {
  const id = game()
  stage.shots = [new Error('There is nothing to see in this game yet.')]
  await C.coverSweep(); await C.coverSweep()
  expect([cover(id), stage.taken]).toEqual([null, 1])
})
