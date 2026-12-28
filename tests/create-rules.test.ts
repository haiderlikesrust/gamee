import { expect, test } from 'vitest'
import { changesOf } from '../src/app/g/[slug]/studio/changes'
import { checkCoin, checkGame, blankForm } from '../src/app/create/form'
import { chapterLine } from '../src/components/rules/chapters'
import { eventProblems } from '../src/components/rules/events'
import { readNumber } from '../src/components/rules/fields'
import { chapterOf, problemsOf, refusedField, rowOf } from '../src/components/rules/problems'
import { ruleStatus, thenOf, thenOptions, whenOptions, withLimit } from '../src/components/rules/rule-parts'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type DialView, type Economy, type GameDetail, type Item, type Rule, type Settings, type Without } from '../src/lib/types'
import { contest, event, HOUR, rule, tier } from './kit'

const settings = settingsSchema.parse({})
const dials: DialView[] = [{ key: 'speed', label: 'Speed', hint: '', min: 0.5, max: 3, step: 0.1, start: 1 }]
const moments = [{ key: 'boss', label: 'a boss is beaten' }]
const item = (more: Partial<Item> = {}): Item => ({ id: 'potion', name: 'Potion', description: '', price: 100, kind: 'consumable', effect: { key: 'lives', value: 1 }, ...more })
const eco = (more: Partial<Economy> = {}): Economy => ({ ...blankEconomy(), ...more })
const wrong = (economy: Economy, s: Partial<Settings> = {}) => problemsOf({ economy, settings: { ...settings, ...s } }, dials)

test('an empty rulebook has no problems', () => expect(wrong(eco())).toEqual({}))

test('every mistake is at its field, in the order of the page, and in a whole sentence', () => {
  const p = wrong(eco({
    items: [item({ name: '', price: NaN }), item({ id: 'b', usd: 5000 }), item({ id: 'c', effect: { key: 'speed', value: 9 } })],
    tiers: [...blankEconomy().tiers, tier('gold', NaN)],
    groups: [{ id: 'g', name: 'Early', who: { kind: 'early', first: 3 }, perks: blankEconomy().tiers[0]!.perks }],
    rules: [rule({ id: 'r', when: { on: 'words', text: '' }, then: [{ do: 'badge', name: '' }] })],
    treasury: { ...blankEconomy().treasury, contests: [contest({ id: 'day', share: 60 })] },
  }), { dials: { speed: 7 }, news: 'x'.repeat(200) })
  expect(Object.keys(p)).toEqual(expect.arrayContaining(['contests.day.share', 'rules.r.when', 'rules.r.then', 'tiers.gold.minHold', 'groups.g.first', 'items.potion.name', 'items.potion.price', 'items.b.usd', 'items.c.value', 'dials.speed', 'news']))
  expect(Object.keys(p).map(chapterOf).filter((c, i, all) => c !== all[i - 1])).toEqual(['money', 'rules', 'players', 'shop', 'feel'])
  expect(Object.values(p).filter((s) => !/^[A-Z].*\.$/.test(s))).toEqual([])
  expect(p['contests.day.share']).toBe('Between 0.5% and 20%.')
  expect(rowOf('items.potion.price')).toBe('potion')
})

test('a rule that promises what cannot be is refused at the half that is wrong', () => {
  expect(wrong(eco({ rules: [rule({ id: 'r', when: { on: 'pack' }, then: [{ do: 'points', points: 5 }], limit: { times: 1, per: 'run' } })] }))['rules.r.then']).toMatch(/pack/)
  expect(wrong(eco({ rules: [rule({ id: 'r', when: { on: 'start' }, then: [{ do: 'coins', coins: 5 }], limit: { times: 1, per: 'run' } })] }))['rules.r.limit']).toMatch(/5 times a day/)
})

test('the sentence of the server finds the field with the line it quotes', () => {
  const economy = eco({ items: [item({ name: 'Free money' })], rules: [rule({ id: 'r', when: { on: 'words', text: 'the pope sneezes' }, then: [{ do: 'badge', name: 'Hero' }] })] })
  const at = (m: string) => refusedField(m, { economy, settings })
  expect(at('The item “Free money” does not work. Say it in other words.')).toBe('items.potion.name')
  expect(at('The rule “the pope sneezes” does not work.')).toBe('rules.r.when')
  expect(at('The badge “Hero” does not work.')).toBe('rules.r.then')
  expect(at('Something else went wrong.')).toBeNull()
})

test('step one and two say what is missing', () => {
  expect(Object.keys(checkCoin(blankForm(), undefined))).toEqual(['name', 'symbol', 'logo'])
  expect(checkCoin({ ...blankForm('Fog', 'FOG'), logo: 'x', firstBuy: 'two' }, undefined)).toEqual({ firstBuy: 'Enter an amount of SOL, like 0.5.' })
  expect(checkGame(blankForm())).toHaveProperty('prompt')
})

test('numbers are read the way people type them', () => {
  expect([readNumber('25k'), readNumber('1.5m'), readNumber('25,000'), readNumber('0,5', true), readNumber(''), readNumber('k')]).toEqual([25_000, 1_500_000, 25_000, 0.5, NaN, NaN])
})

test('an event needs a name, an hour of notice, and a time nobody else has', () => {
  const now = Date.now()
  expect(eventProblems(event(3 * HOUR, 2 * HOUR), [], now)).toEqual({})
  expect(eventProblems(event(3 * HOUR, 2 * HOUR, { name: ' ' }), [], now)).toHaveProperty('name')
  expect(eventProblems(event(HOUR / 2, HOUR), [], now).startsAt).toMatch(/at least an hour before it starts/)
  expect(eventProblems(event(3 * HOUR, HOUR / 2), [], now).endsAt).toMatch(/last at least an hour/)
  expect(eventProblems(event(3 * HOUR, HOUR, { endsAt: NaN }), [], now).endsAt).toBe('Say how long it lasts.')
  expect(eventProblems(event(3 * HOUR, 2 * HOUR), [{ name: 'Race', startsAt: now + 4 * HOUR, endsAt: now + 9 * HOUR }], now).startsAt).toMatch(/“Race” is on/)
})

// ---- Rules ----------------------------------------------------------------------

const boss = rule({ id: 'boss', when: { on: 'moment', key: 'boss', nth: 1 }, then: [{ do: 'coins', coins: 500 }] })
const ghost = rule({ id: 'ghost', when: { on: 'words', text: 'the light goes out' }, then: [{ do: 'words', text: 'a ghost appears' }], limit: { times: 1, per: 'run' } })
const live = (rules: Rule[], waitingRules: string[] = []) => ({ economy: eco({ rules }), waitingRules }) as unknown as GameDetail

test('a rule says whether it works now, and why not', () => {
  const now = (r: Rule, o: { live?: GameDetail; without?: Without[]; packs?: boolean; pays?: boolean } = {}) => ruleStatus(r, { moments, without: o.without ?? [], live: o.live ?? null }, o.packs ?? true, o.pays ?? true)
  expect(now(boss)).toMatchObject({ is: 'works', why: 'Begins when the AI has built the first version. The coins are paid when the day is over.' })
  expect(now(boss, { pays: false }).is).toBe('never')
  expect(now({ ...boss, on: false }).is).toBe('off')
  expect(now(rule({ id: 'x', when: { on: 'moment', key: 'gone', nth: 1 }, then: [{ do: 'life', lives: 1 }] })).is).toBe('waits')
  expect(now(rule({ id: 'x', when: { on: 'end' }, then: [{ do: 'pack' }] }), { packs: false }).is).toBe('never')
  expect(now(ghost)).toEqual({ is: 'waits', why: 'Waits for the AI. It has to build “the light goes out” and “a ghost appears” first.' })
  // The AI has built it, until somebody changes the words.
  expect(now(ghost, { live: live([ghost]) }).is).toBe('works')
  expect(now(ghost, { live: live([ghost], ['ghost']) }).is).toBe('waits')
  expect(now({ ...ghost, then: [{ do: 'words', text: 'a whale appears' }] }, { live: live([ghost]) }).is).toBe('waits')
  expect(now(boss, { live: live([]) }).why).toMatch(/as soon as you save/)
  // It is in the game, and the creator has just changed it.
  expect(now(boss, { live: live([boss]) }).why).toMatch(/^Works now/)
  expect(now({ ...boss, when: { on: 'end' } }, { live: live([boss]) }).why).toMatch(/as soon as you save/)
  expect(now({ ...boss, then: [{ do: 'coins', coins: 900 }] }, { live: live([boss]) }).why).toMatch(/as soon as you save/)
  // A gem tray has no weather. A rule from before says so, whatever else it does.
  const rain = rule({ id: 'x', when: { on: 'start' }, then: [{ do: 'look', weather: 'rain' }] })
  expect(now(rain, { without: ['weather'] })).toEqual({ is: 'never', why: 'This game has no weather. So this rule does nothing.' })
  expect(now({ ...rain, then: [{ do: 'look', time: 'night', weather: 'rain' }, { do: 'points', points: 5 }] }, { without: ['weather'], live: live([rain]) }).why).toBe('This game has no weather. So a part of this rule does nothing.')
  expect(now(rain, { without: ['time', 'heal'] }).is).toBe('works')
})

test('what cannot be picked says why', () => {
  expect(whenOptions({ moments }, { items: [] }, false).filter((o) => o.off).map((o) => o.id)).toEqual(['buy', 'pack'])
  expect(whenOptions({ moments }, { items: [item()] }, true)[0]).toMatchObject({ id: 'moment:boss', group: 'In your game' })
  const off = (when: Rule['when']) => thenOptions(when, { items: [item()] }, true).filter((o) => o.off).map((o) => o.id)
  expect(off({ on: 'moment', key: 'boss', nth: 1 })).toEqual([])
  expect(off({ on: 'buy' })).toEqual(['points', 'score', 'life', 'heal', 'boost', 'look', 'coins'])
  expect(off({ on: 'pack' })).toContain('coins')
  const none = (without: Without[]) => thenOptions({ on: 'start' }, { items: [item()] }, true, without).filter((o) => o.off).map((o) => [o.id, o.off])
  expect(none(['time', 'weather', 'heal'])).toEqual([['heal', 'Players have no health in this game.'], ['look', 'This game has no time of day.']])
  // One of two is still something to pick, and then the picker leaves the other one out.
  expect(none(['weather', 'damage'])).toEqual([])
  expect([thenOf('look', { items: [] }, undefined, ['time']), thenOf('boost', { items: [] }, undefined, ['speed'])]).toMatchObject([{ weather: 'fog' }, { what: 'damage' }])
})

test('something to keep is never given in every run', () => {
  expect(withLimit({ ...boss, limit: { times: 20, per: 'run' } }).limit).toEqual({ times: 1, per: 'day' })
  expect(withLimit({ ...boss, then: [{ do: 'badge', name: 'Hero' }], limit: { times: 1, per: 'run' } }).limit).toEqual({ times: 1, per: 'ever' })
  expect(withLimit(ghost)).toEqual(ghost)
})

test('a closed chapter says what is set, or nothing', () => {
  const g = { symbol: 'FOG', economy: eco(), moments }
  const line = (id: Parameters<typeof chapterLine>[0], economy: Economy, s = settings) => chapterLine(id, { economy, settings: s }, { ...g, economy }, dials, {})
  for (const id of ['money', 'rules', 'players', 'shop', 'feel', 'notes', 'packs'] as const) expect(line(id, eco())).toBeNull()
  expect(line('rules', eco({ rules: [ghost, boss] }))).toBe('When the light goes out, a ghost appears, once a run. And 1 more rule.')
  expect(line('feel', eco(), { ...settings, look: { time: 'night' }, dials: { speed: 2 } })).toBe('Always night. Speed at 2.')
  expect(line('players', eco({ tiers: [...blankEconomy().tiers, tier('gold', NaN)] }))).toBe('Gold, from ... FOG.')
})

// ---- The save sheet -----------------------------------------------------------------

test('every change is told once, under the time from which it counts', () => {
  const before = { economy: eco({ items: [item()], rules: [boss] }), settings, plugins: {} }
  const after = {
    economy: eco({
      items: [item({ price: 200 })], rules: [{ ...boss, on: false }, ghost], tiers: [...blankEconomy().tiers, tier('gold', 900)],
      treasury: { ...blankEconomy().treasury, fees: { prizes: 50, events: 50, build: 0, burn: 0 }, contests: [contest()] },
    }),
    settings: { ...settings, news: 'Hello', minutes: 5 as const, dials: { speed: 2 }, never: 'Blood' },
    plugins: { 'collector-crypt': { idea: 'After a boss', packs: [] } },
  }
  const works = (r: Rule) => r.id !== 'ghost'
  const got = Object.fromEntries(changesOf(before, after, { symbol: 'FOG', moments, dials, works }).map((c) => [c.when, c.lines.join(' | ')]))
  expect(Object.keys(got)).toEqual(['Right away', 'From the next trade and the next purchase', 'From the next round', 'The next time somebody opens the game', 'With the next build of the AI'])
  expect(got['Right away']).toMatch(/switched off.*Gold.*Potion costs 200 FOG.*Hello.*Card packs are on/s)
  expect(got['From the next trade and the next purchase']).toMatch(/50% of the treasury’s fees/)
  expect(got['From the next round']).toMatch(/Best of the day/)
  expect(got['The next time somebody opens the game']).toMatch(/Speed.*2/)
  expect(got['With the next build of the AI']).toMatch(/ghost.*must never build.*where packs belong/s)
  expect(got['Right away']).not.toMatch(/ghost/)
  expect(changesOf(before, before, { symbol: 'FOG', moments, dials, works })).toEqual([])
})
