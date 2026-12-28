import { expect, test } from 'vitest'
import { finish, readSaved, blankForm } from '../src/app/create/form'
import { finalEconomy, isBlank, knownDials, pack, reviveCup, reviveEconomy, reviveSettings, unpack } from '../src/components/rules/draft'
import { packsOn, packWords, revivePlugins, usablePlugins } from '../src/components/rules/plugins'
import { suggestion, withoutSuggested } from '../src/components/rules/suggest'
import { colourOf, letterOf } from '../src/app/create/letter-logo'
import { notTaken } from '../src/components/rules/chapters'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type Economy, type Item, type PublicConfig, type Rule } from '../src/lib/types'
import { contest, rule as fullRule, tier } from './kit'

const settings = settingsSchema.parse({})
const config = { higgsfield: true, solUsd: 100, launch: { startCapSol: 27.96, fullCapSol: 410.88, fees: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, firstSlotTaxBps: 100, vToken: '1073000000000000', vQuote: '30000000000', realToken: '793100000000000', launchCost: '7000000' }, fees: { curve: { totalBps: 125, creatorBps: 30, protocolBps: 95, lpBps: 0 }, steps: [], toBuilding: 50 }, plugins: { jupiter: { mode: 'demo', why: null }, 'collector-crypt': { mode: 'demo', why: null } } } as unknown as PublicConfig
const item = (more: Partial<Item>): Item => ({ id: 'potion', name: 'Potion', description: '', price: 100, kind: 'consumable', effect: { key: 'lives', value: 1 }, ...more })
const rule = (more: Partial<Rule>): Rule => fullRule({ id: 'r', when: { on: 'start' }, then: [{ do: 'points', points: 5 }], ...more })
/** Out to the browser and back. */
const again = (x: unknown) => unpack(pack(x))

test('a new form has nothing in it that players would notice', () => {
  const f = blankForm()
  expect(isBlank(f)).toBe(true)
  expect(f.plugins).toEqual({})
  expect([f.economy.items, f.economy.rules, f.economy.groups, f.economy.treasury.contests, f.economy.tiers.length]).toEqual([[], [], [], [], 1])
})

test('half-typed fields survive a reload: no name yet, no number yet', () => {
  const e: Economy = {
    ...blankEconomy(), items: [item({ name: '', price: NaN })], groups: [{ id: 'g', name: '', who: { kind: 'spent', coins: NaN }, perks: blankEconomy().tiers[0]!.perks }], rules: [rule({ when: { on: 'score', points: NaN } })],
    treasury: { ...blankEconomy().treasury, contests: [contest({ name: '', share: NaN })], rulePay: { share: 10, minHold: NaN } },
  }
  expect(reviveEconomy(again(e))).toEqual(e)
})

test('a row that is broken beyond use is dropped, and the others stay', () => {
  const e = { ...blankEconomy(), items: [item({ id: 'good' }), { id: 'bad', name: 'No effect' }, null], rules: [rule({}), { id: 'x', when: { on: 'full moon' }, then: [] }] }
  const back = reviveEconomy(again(e))
  expect(back.items.map((i) => i.id)).toEqual(['good'])
  expect(back.rules).toHaveLength(1)
  expect(reviveEconomy('nonsense')).toEqual(blankEconomy())
  expect(reviveEconomy({ treasury: { fees: { prizes: 90, events: 90, build: 0, burn: 0 } } }).treasury.fees.events).toBe(100)
})

test('one odd setting does not take the others with it', () => {
  expect(reviveSettings({ news: 'Saturday', minutes: 7, look: { time: 'night' }, dials: { speed: NaN } })).toMatchObject({ news: 'Saturday', minutes: 0, look: { time: 'night' }, dials: { speed: NaN } })
  expect(reviveSettings(null)).toEqual(settings)
})

test('a draft from before the rulebook only keeps what the creator changed by hand', () => {
  const ours = { items: [item({})], tiers: [tier('Player', 0), tier('Holder', 100_000)], rewards: { enabled: true, dailyTreasuryPercent: 5, winners: 4, minHoldToWin: 10 } }
  const old = (touched: object) => readSaved(again({ form: { name: 'Fog Racer', symbol: 'FOG', prompt: 'A race in the fog', economy: ours }, touched }))!
  expect(old({}).form).toMatchObject({ name: 'Fog Racer', symbol: 'FOG', prompt: 'A race in the fog', economy: blankEconomy() })
  expect(old({ items: true }).form.economy).toMatchObject({ items: [{ id: ours.items[0]!.id }], tiers: [{ minHold: 0 }] })
  expect(old({ rewards: true }).form.economy.treasury).toMatchObject({ fees: { prizes: 100 }, contests: [{ winners: 4, share: 5 }] })
  expect(readSaved(null)).toBeNull()
  expect(readSaved({ form: 3 })).toBeNull()
})

test('card packs of an old draft lose their spots and keep the packs', () => {
  const old = { 'collector-crypt': { spots: [{ pack: 'pokemon_50', title: 'Dock', place: 'x' }, { pack: 'pokemon_50' }, { pack: 'no such id !' }] }, jupiter: {} }
  expect(revivePlugins(old)).toEqual({ 'collector-crypt': { idea: '', packs: ['pokemon_50'] }, jupiter: {} })
  expect(revivePlugins(undefined)).toEqual({})
})

test('packs that this site cannot offer are not sent, and stay in the draft', () => {
  const on = packsOn(config)
  expect(usablePlugins(on, config)).toEqual({ 'collector-crypt': { idea: '', packs: [] }, jupiter: {} })
  expect(usablePlugins(on, undefined)).toEqual({})
  expect(usablePlugins({ jupiter: {} }, config)).toEqual({})
})

test('the words about packs come from the prompt as they were written', () => {
  expect(packWords('A pirate game. Rip a pack of Pokemon cards after every boss! Sharks too.')).toBe('Rip a pack of Pokemon cards after every boss!')
  expect(packWords('A pirate with a jetpack')).toBeNull()
})

test('an event somebody was planning comes back, also without a name', () => {
  const e = { name: '', measure: 'best', boosts: false, winners: 3, split: 'steep', minHold: 0, minScore: 0, line: '', startsAt: 1, endsAt: NaN, share: 50, twist: { dials: {}, look: {} } }
  expect(reviveCup(again(e))).toEqual(e)
  expect(reviveCup(null)).toBeNull()
  expect(reviveCup({ name: 'x', startsAt: 'tomorrow' })).toBeNull()
})

test('dials that stand where the game has them are not a change', () => {
  expect(knownDials({ ...settings, dials: { speed: 2, jump: 1, gone: 9 } }, [{ key: 'speed', start: 1 }, { key: 'jump', start: 1 }]).dials).toEqual({ speed: 2 })
})

test('new rows get readable ids, and everything that points at them follows', () => {
  const e = finalEconomy({
    ...blankEconomy(),
    items: [item({ id: 'new-1', name: 'Swamp boots', tier: 'new-3' }), item({ id: 'new-2', name: 'Swamp Boots' })],
    tiers: [...blankEconomy().tiers, { ...tier('Veteran', 900, { items: ['new-1'] }), id: 'new-3' }, { ...tier('Regular', 100), id: 'new-4' }],
    rules: [rule({ id: 'r-abc', who: { tier: 'new-3' }, when: { on: 'buy', item: 'new-2' }, then: [{ do: 'item', item: 'new-1' }], limit: { times: 1, per: 'day' } })],
  })
  expect(e.items.map((i) => [i.id, i.tier])).toEqual([['swamp-boots', 'veteran'], ['swamp-boots-2', undefined]])
  // A ladder goes up, however it was typed.
  expect(e.tiers.map((t) => t.id)).toEqual(['everyone', 'regular', 'veteran'])
  expect(e.tiers[2]!.perks.items).toEqual(['swamp-boots'])
  expect(e.rules[0]).toMatchObject({ id: 'r-abc', who: { tier: 'veteran' }, when: { item: 'swamp-boots-2' }, then: [{ item: 'swamp-boots' }] })
})

test('what is sent at launch is what was set', () => {
  const form = { ...blankForm('Moss Bastion', 'MOSS'), logo: '/uploads/a.webp', prompt: 'A fort in a marsh', firstBuy: '0.5', plugins: packsOn(config), settings: { ...settings, minutes: 5 as const, dials: { speed: 2, other: 1 } } }
  const { draft, firstBuy } = finish(form, config, [{ key: 'speed', label: 'Speed', hint: '', min: 0, max: 3, step: 0.1, start: 1 }])
  expect(firstBuy).toBe(500_000_000n)
  expect(draft).toMatchObject({ name: 'Moss Bastion', plugins: { 'collector-crypt': { packs: [] }, jupiter: {} }, settings: { minutes: 5, dials: { speed: 2 } } })
  expect(() => finish({ ...form, name: '' }, config, [])).toThrow(/launch again/)
})

test('a suggestion adds only what is said, and goes out again without touching the rest', () => {
  const plan = { economy: { ...blankEconomy(), items: [item({ id: 'lantern', name: 'Lantern' })], rules: [rule({ when: { on: 'end' }, then: [{ do: 'item', item: 'lantern' }], limit: { times: 1, per: 'day' } })] }, moments: [], said: [] }
  const mine = { economy: { ...blankEconomy(), items: [item({ id: 'mine', name: 'My own' })] }, settings }
  const s = suggestion('shop', mine, plan, 'A lantern in the fog', 'FOG')!
  expect(s.lines).toHaveLength(1)
  expect(s.book.economy.items.map((i) => i.name)).toEqual(['My own', 'Lantern'])
  expect(withoutSuggested(s.book, s.mark)).toEqual(mine)
  // It is all there already.
  expect(suggestion('shop', s.book, plan, '', 'FOG')).toBeNull()
  // A gift from a shop that was not taken over becomes something that exists.
  expect(suggestion('rules', mine, plan, '', 'FOG')!.book.economy.rules[0]!.then).toEqual([{ do: 'badge', name: 'Regular' }])
})

test('a letter can stand in for a logo', () => {
  expect(['Burnt Toast', '$rat 9000', '  éclair', '東京 run', '!!!', ''].map(letterOf)).toEqual(['B', 'R', 'É', '東', '', ''])
  // Always the same colour for the same name, and never the yellow of the coin.
  const colours = ['MOSS', 'TOAST', 'LAMP', 'RAIN', 'Moth Lantern', 'x'].map(colourOf)
  expect(colours).toEqual(['MOSS', 'TOAST', 'LAMP', 'RAIN', 'Moth Lantern', 'x'].map(colourOf))
  expect(new Set(colours).size).toBeGreaterThan(2)
  expect(colours.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
})

test('a rule from the description is offered first, and only until it is taken', () => {
  const said = [rule({ id: 'x', when: { on: 'end' }, then: [{ do: 'badge', name: 'Night owl' }], limit: { times: 1, per: 'ever' } })]
  const mine = { economy: blankEconomy(), settings }
  expect(suggestion('rules', mine, { economy: blankEconomy(), moments: [], said }, '', 'FOG')!.lines).toEqual(['When a run ends, the player gets the badge “Night owl”, only once.'])
  expect(notTaken(said, [])).toHaveLength(1)
  expect(notTaken(said, [{ ...said[0]!, id: 'taken' }])).toEqual([])
})

test('taking a suggestion out keeps what was changed by hand since', () => {
  const book = { economy: blankEconomy(), settings }
  const s = suggestion('feel', book, { economy: blankEconomy(), moments: [], said: [] }, 'A night race through snow', 'ICE')!
  expect(s.book.settings).toMatchObject({ look: { time: 'night', weather: 'snow' }, minutes: 5 })
  // A game under a lamp is not told that it is always night.
  expect(suggestion('feel', book, { economy: blankEconomy(), moments: [], said: [], without: ['time', 'weather'] }, 'A night race through snow', 'ICE')!.lines).toEqual(['A run ends after 5 minutes, so everybody has the same time for a high score.'])
  const changed = { ...s.book, settings: { ...s.book.settings, minutes: 10 as const } }
  expect(withoutSuggested(changed, s.mark).settings).toMatchObject({ look: {}, minutes: 10 })
})
