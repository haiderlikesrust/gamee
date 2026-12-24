import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, test } from 'vitest'
import { fieldWith, refusedField } from '../src/components/rules/problems'
import type { Brief } from '../src/lib/brief'
import { aboutOf } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import { draftSchema, type Draft, type Economy } from '../src/lib/types'
import { contest, event, fees, HOUR, kit, plan, rule, wallet } from './kit'

// The lock before a launch asks about everything that cannot be true. An answer changes no text, so a promise about
// money that buyers and players read has to be gone from the text itself, at the launch and at every save after it.

const k = await kit('promises')
const creator = await import('../src/lib/server/creator')
const { linesOf } = await import('../src/lib/server/wording')
const { safetyView } = await import('../src/app/admin/safety-server')
const { saveImage } = await import('../src/lib/server/uploads')
const { default: sharp } = await import('sharp')

let logo = ''
beforeAll(async () => { logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }) })
const PROMISE = 'Every holder gets 1 SOL a day from the treasury.'
const blank: Draft['settings'] = { dials: {}, look: {}, minutes: 0, news: '', wishes: {}, never: '' }
const launch = async (more: Partial<Draft>) => k.launch.prepareLaunch(draftSchema.parse({
  name: 'Neon Lap', symbol: 'LAP', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, economy: blankEconomy(), settings: blank,
  prompt: 'A racing game through a neon city. Dodge traffic, collect fuel and beat your best lap.', ...more,
}), wallet(), 0n).then((p: { gameId: string }) => p.gameId, (e: { code?: string; message: string }) => `${e.code}: ${e.message}`)
const not = (how: 'out' | 'you' | 'instead' | 'meant', wish = 'gets 1 SOL'): Brief => ({ game: '', must: [], never: [], coins: [], not: ['holders', 'othermoney', 'first', 'pot', 'luck', 'self'].map((id) => ({ id, wish, how, ...(how === 'instead' && { instead: 'Best score wins.' }) })) })
const sold = (more: Partial<Economy> = {}): Economy => ({ ...blankEconomy(), treasury: plan({ fees: fees({ prizes: 50, events: 50 }), contests: [contest()] }), ...more })
const item = (name: string, description: string) => ({ id: 'gold', name, description, price: 1000, kind: 'cosmetic' as const, effect: { key: 'skin', value: 1 } })

describe('a launch', () => {
  test('no answer settles what the description of the coin promises', async () => {
    for (const how of ['out', 'you', 'instead'] as const) expect(await launch({ description: PROMISE, brief: not(how) })).toMatch(/^open_wish: .*Everybody reads that as a promise/)
    // The game may ask for it, because the AI leaves it out and nobody buys because of it.
    expect(await launch({ prompt: `A racing game through a neon city. ${PROMISE}`, brief: not('out') })).not.toMatch(/^open/)
  })
  test('news, events, contests, items and badges are read as well', async () => {
    const badge = rule({ id: 'b', when: { on: 'end' }, then: [{ do: 'badge', name: 'Win 50 SOL' }] })
    const cases: Partial<Draft>[] = [
      { settings: { ...blank, news: PROMISE } }, { economy: sold({ items: [item('Gold ticket', PROMISE)] }) }, { economy: sold({ rules: [badge] }) },
      { economy: sold({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ name: 'Win 50 SOL' })] }) }) },
      { economy: sold(), events: [{ ...contest({ name: 'Boss weekend' }), share: 10, line: 'The best one gets 50 SOL', after: 60, lasts: 60, twist: { dials: {}, look: {} } }] },
    ]
    for (const [i, c] of cases.entries()) {
      expect([i, await launch({ ...c, brief: not('out') })]).toEqual([i, expect.stringMatching(/^open_wish: /)])
      // The page leads to the field.
      const d = { economy: blankEconomy(), settings: blank, ...c } as Draft
      expect(fieldWith(['50 SOL', '1 SOL'], { ...d, events: d.events?.map((e) => ({ ...e, id: 'e1' })) as never })).toBe(['news', 'items.gold.description', 'rules.b.then', 'contests.day.name', 'events.e1.line'][i])
    }
  })
  test('what is not meant that way goes through, and the owner of the site sees it', async () => {
    const id = await launch({ description: 'In the story the hero gets 1 SOL a day for driving a taxi.', brief: not('meant') })
    expect(id).not.toMatch(/^open/)
    expect(safetyView().alerts.filter((a) => /promise of money/.test(a.title))).toEqual([])
    k.run(`UPDATE games SET status = 'live' WHERE id = ?`, id)
    expect(safetyView().alerts.filter((a) => /promise of money/.test(a.title))).toEqual([{ bad: false, title: 'One coin has words that sound like a promise of money', text: expect.stringMatching(/Neon Lap: “gets 1 SOL”\.$/) }])
  })
})

describe('a save', () => {
  test('is refused at the line, unless it stood there before or is meant another way', async () => {
    const g = await k.game(sold())
    const why = (fn: () => unknown) => { try { fn(); return null } catch (e) { return (e as { code: string }).code === 'open_line' ? (e as Error).message : e } }
    const save = (e: Economy, meant = false) => why(() => creator.updateEconomy(k.row(g.id), g.creator, e, meant))
    const gold = sold({ items: [item('Gold ticket', PROMISE)] })
    const refused = save(gold)
    expect(refused).toMatch(/^The description of “Gold ticket” does not work\. “.*” is a promise that nobody keeps\. /)
    expect(refusedField(refused as string, { economy: gold, settings: blank })).toBe('items.gold.description')
    expect(save(sold({ treasury: plan({ fees: fees({ prizes: 100 }), contests: [contest({ name: 'Win 50 SOL' })] }) }))).toMatch(/^The name of the contest “Win 50 SOL” does not work/)
    expect(save(gold, true)).toBeNull()
    expect(save({ ...gold, items: [{ ...gold.items[0]!, price: 2000 }] })).toBeNull()

    expect(why(() => creator.updateSettings(k.row(g.id), g.creator, { news: PROMISE }))).toMatch(/^The news does not work/)
    const cup = (more: object) => event(HOUR, HOUR, { share: 10, ...more })
    expect(why(() => creator.planEvent(k.row(g.id), g.creator, cup({ line: 'The best one gets 50 SOL' })))).toMatch(/^The line does not work/)
    expect(why(() => creator.planEvent(k.row(g.id), g.creator, cup({ line: 'The best one gets 50 SOL' }), true))).toBeNull()
  })
})

test('the words this site proposes itself are no promise, and page and server read the same lines', async () => {
  const { promisesIn } = await import('../src/lib/server/ai/ask/locks')
  const texts = ['src/components/rules/suggest.ts', 'src/components/rules/first-hours.tsx', 'src/components/rules/events.tsx', 'src/components/rules/contests.tsx', 'src/lib/server/ai/ask/coins.ts', 'src/lib/server/ai/plan.ts']
    .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/(?:name|line|description|news|placeholder)(?:: |=)['"]((?:\\.|[^'"\\\n]){3,})['"]/g)].map((m) => m[1]!))
  expect(texts.length).toBeGreaterThan(8)
  expect(texts.filter((t) => promisesIn(t, false).length)).toEqual([])
  for (const t of ['Best of the day wins a part of the pot', 'New boss on Friday. The best five share the prize.', 'Lucky Friday', 'Winner takes all', 'Jackpot hour']) expect([t, promisesIn(t, true)]).toEqual([t, []])
  const e = sold({ items: [item('Gold', 'Shines')], rules: [rule({ id: 'b', when: { on: 'end' }, then: [{ do: 'badge', name: 'Racer' }, { do: 'say', text: 'Well done' }] })] })
  const { names = [], lines = [] } = aboutOf({ economy: e })
  expect([...names, ...lines].sort()).toEqual(linesOf(e).map(([, text]) => text).filter((t) => t !== 'Everyone').sort())
})
