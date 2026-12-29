import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import type { Draft } from '../src/lib/types'
import { MANIFEST, sandbox } from './builder-helpers'
import { wallet } from './kit'

// A mix from the draft to the coin page: what is kept, what is said, and what an ordinary launch still looks like.

const root = sandbox({ SITE_URL: 'http://localhost:3101', AI_MODE: 'demo' })
const folder = path.join(root, 'games/templates'), put = (id: string) => {
  mkdirSync(path.join(folder, id), { recursive: true })
  writeFileSync(path.join(folder, id, 'manifest.json'), JSON.stringify({ ...MANIFEST, template: id }))
  writeFileSync(path.join(folder, id, 'main.js'), 'import { defineGame } from "@ploot/engine"\nexport default defineGame({})\n')
  writeFileSync(path.join(folder, id, 'TEMPLATE.md'), '# Guide')
}
rmSync(folder, { recursive: true, force: true })
for (const id of ['racer', 'runner', 'slasher', 'puzzle']) put(id)
const D = await import('../src/lib/server/db')
const launch = await import('../src/lib/server/launch')
const games = await import('../src/lib/server/games')
const { POST: planRoute } = await import('../src/app/api/plan/route')
const { POST: askRoute } = await import('../src/app/api/ask/route')
const { readSaved, blankForm, finish } = await import('../src/app/create/form')
const { storedBrief } = await import('../src/lib/server/brief')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

let logo = ''
beforeAll(async () => { logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }) })
afterAll(() => { D.db().close(); process.chdir(path.parse(root).root); try { rmSync(root, { recursive: true, force: true }) } catch { /* Windows lets go of a folder a little later. */ } })
beforeEach(() => { for (const t of ['asks', 'rate_limits', 'plans', 'kv']) D.run(`DELETE FROM ${t}`) })

const MIX = 'A racing game with puzzle rooms between the laps'
const draft = (more: Partial<Draft> = {}): Draft => ({ name: 'Turn Lane', symbol: 'TURN', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt: MIX, economy: blankEconomy(), settings: { dials: {}, wishes: {}, never: '' } as unknown as Draft['settings'], ...more })
async function live(more: Partial<Draft> = {}) {
  const who = wallet(), p = await launch.prepareLaunch(draft(more), who, 0n)
  await launch.settleIntent(p.signable.intent, `demo:${p.signable.intent}`, who)
  const row = games.gameById(p.gameId)!
  return { row, card: games.gameDetail(row), said: D.all<{ message: string }>(`SELECT message FROM events WHERE game_id = ? AND type = 'base'`, p.gameId).map((e) => e.message), brief: storedBrief(p.gameId) }
}

describe('the launch', () => {
  test('keeps both games and says so', async () => {
    const { row, card, said } = await live()
    expect([row.template, row.second]).toEqual(['racer', 'puzzle'])
    expect([card.template, card.second]).toEqual(['racer', 'puzzle'])
    expect(said).toEqual([expect.stringMatching(/^This game starts from the Drift racer base and gets parts of our .+, as its prompt asks\.$/)])
  })
  test('the other way round, as they pressed it', async () => {
    const { row } = await live({ mix: { lead: 'puzzle' } })
    expect([row.template, row.second]).toEqual(['puzzle', 'racer'])
  })
  test('only the first is a game of one, and the AI hears that the rest stays out', async () => {
    const { row, card, said, brief } = await live({ mix: { lead: 'racer', only: true } })
    expect([row.template, row.second]).toEqual(['racer', null])
    expect(card).not.toHaveProperty('second')
    expect(said).toEqual(['This game starts from the Drift racer base, the closest match to its prompt.'])
    expect(brief?.never).toContain('Parts of the puzzle game.')
  })
  test('an ordinary one has no second, whatever the page sends', async () => {
    const { row, card, brief } = await live({ prompt: 'Drift karts through a rainy city at night', mix: { lead: 'puzzle', only: true } })
    expect([row.template, row.second]).toEqual(['racer', null])
    expect(card).not.toHaveProperty('second')
    expect(brief).toBeNull()
  })
})

describe('what the page asks for', () => {
  const ask = async (route: typeof planRoute, body: object) => (await route(new Request('http://localhost:3101/api/x', { method: 'POST', body: JSON.stringify(body), headers: { origin: 'http://localhost:3101', 'content-type': 'application/json' } }) as never, { params: Promise.resolve({}) } as never)).json() as Promise<Record<string, never>>
  test('the plan and the questions follow the press', async () => {
    const { plan } = await ask(planRoute, { prompt: MIX }) as unknown as { plan: { template: string; ours: boolean; mix: object } }
    expect(plan).toMatchObject({ template: 'racer', ours: true, mix: { main: 'racer', second: 'puzzle' } })
    expect(await ask(planRoute, { prompt: MIX, mix: { lead: 'puzzle' } })).toMatchObject({ plan: { template: 'puzzle', ours: true } })
    expect(await ask(askRoute, { prompt: MIX, template: 'racer' })).toMatchObject({ ask: { kind: 'racer', understood: expect.stringMatching(/^Racing game with parts of the puzzle game\./) } })
    expect(await ask(askRoute, { prompt: MIX, template: 'racer', mix: { lead: 'puzzle' } })).toMatchObject({ ask: { kind: 'puzzle' } })
    const only = await ask(askRoute, { prompt: MIX, template: 'racer', mix: { lead: 'racer', only: true } }) as unknown as { ask: { understood: string; missing?: object } }
    expect(only.ask.understood).toMatch(/^A racing game without parts of the puzzle game\. /)
    expect(only.ask).not.toHaveProperty('missing')
  })
})

test('the draft in the browser keeps the press, and nonsense in it is dropped', () => {
  const form = { ...blankForm('Turn Lane', 'TURN'), logo: '/uploads/x.webp', prompt: MIX }
  const config = { together: false, higgsfield: false, plugins: {} } as never
  const back = (mix: unknown) => readSaved(JSON.parse(JSON.stringify({ form: { ...form, mix }, suggested: {}, packsSet: false })))!.form.mix
  expect(back({ lead: 'puzzle' })).toEqual({ lead: 'puzzle' })
  expect(back({ lead: 'racer', only: true })).toEqual({ lead: 'racer', only: true })
  expect([back(undefined), back({ lead: 'nothing' }), back('x')]).toEqual([undefined, undefined, undefined])
  expect(finish({ ...form, mix: { lead: 'puzzle' } }, config, []).draft.mix).toEqual({ lead: 'puzzle' })
})
