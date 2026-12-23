import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, test } from 'vitest'
import type { TemplateId } from '../src/lib/types'
import { FakeRouter, MANIFEST, sandbox } from './builder-helpers'

// Somebody who came from a base game keeps it. Nothing is asked, paid or stored for that.

const root = sandbox()
const D = await import('../src/lib/server/db')
const O = await import('../src/lib/server/ai/openrouter')
const { planFor } = await import('../src/lib/server/ai/plan')

const router = new FakeRouter()
beforeAll(async () => { await router.start(); O.useFakeOpenRouter(router.url) })
afterAll(() => router.stop())
beforeEach(() => { router.chats = []; D.run('DELETE FROM plans'); library('fps', 'racer', 'runner') })
/** Makes exactly these templates exist on disk. */
function library(...ids: TemplateId[]) {
  const all = path.join(root, 'games/templates')
  rmSync(all, { recursive: true, force: true })
  for (const id of ids) {
    mkdirSync(path.join(all, id), { recursive: true })
    writeFileSync(path.join(all, id, 'main.js'), 'export default {}')
    writeFileSync(path.join(all, id, 'TEMPLATE.md'), '# Guide')
    writeFileSync(path.join(all, id, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id }))
  }
}
const chosen = (prompt: string, start: TemplateId) => planFor(prompt, { mayUseModel: true, start })

test('the chosen base stays, whatever the description says', async () => {
  const plan = await chosen('Drift karts through a rainy city at night', 'fps')
  expect(plan).toMatchObject({ template: 'fps', fit: 'loose', chosen: true, closer: 'racer' })
  expect(plan.economy.items.length).toBeGreaterThan(0)
})

test('says nothing when the description fits, or does not clearly mean another kind of game', async () => {
  const fits = await chosen('Drift karts through a rainy city at night', 'racer')
  expect(fits).toMatchObject({ template: 'racer', fit: 'good', chosen: true })
  expect(fits).not.toHaveProperty('closer')
  const vague = await chosen('A walk with my aunt', 'fps')
  expect(vague).toMatchObject({ template: 'fps', fit: 'good', chosen: true })
  expect(vague).not.toHaveProperty('closer')
})

test('a wish that no base serves better than the chosen one gets no advice', async () => {
  library('racer')
  const plan = await chosen('An arena shooter with rocket launchers and headshots', 'racer')
  expect(plan).toMatchObject({ template: 'racer', fit: 'loose' })
  expect(plan).not.toHaveProperty('closer')
})

test('costs nothing and is not kept: the same words without a choice still decide by themselves', async () => {
  await chosen('Drift karts through a rainy city at night', 'fps')
  await chosen('A walk with my aunt', 'fps')
  expect(router.chats).toHaveLength(0)
  expect(D.all('SELECT 1 FROM plans')).toHaveLength(0)
  const own = await planFor('Drift karts through a rainy city at night', { mayUseModel: false })
  expect(own.template).toBe('racer')
  expect(own).not.toHaveProperty('chosen')
})

test('a base that is not there is refused with a way on', async () => {
  library('racer')
  await expect(chosen('Drift karts through a rainy city at night', 'fps')).rejects.toMatchObject({ status: 409, code: 'no_start', message: expect.stringContaining('Pick another one') })
})
