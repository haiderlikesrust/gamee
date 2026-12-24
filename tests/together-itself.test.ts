import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { TogetherQuestion } from '../src/components/together/question'
import { meetWords, togetherWords } from '../src/components/together/words'
import { linesOf, type MatchFormat } from '../src/lib/match'
import { aboutOf, openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import { asSaid, keepOpen, unanswered, withFormats, withPart, type Book } from '../src/lib/together'
import { settingsSchema, type Draft, type Economy, type Settings } from '../src/lib/types'
import { kit, wallet } from './kit'

// "Last one to survive wins" in a description is a match, and nobody has to press anything for it. The page and the launch
// ask the same function, an answer of the creator always wins, and another description is another game.

vi.mock('../src/lib/server/env', async (real) => { const e = await real<typeof import('../src/lib/server/env')>(); return { ...e, roomsAt: () => ({ url: 'http://localhost:1', mac: () => '' }) } })
await kit('together-itself')
const D = await import('../src/lib/server/db'), { prepareLaunch } = await import('../src/lib/server/launch'), { gameById } = await import('../src/lib/server/games')
const { askWithLocks, startOf } = await import('../src/lib/server/ai/lock'), { planFor } = await import('../src/lib/server/ai/plan')
const { deskFor } = await import('../src/lib/server/ai/ask'), { checkQuestions, systemPrompt } = await import('../src/lib/server/ai/ask/model'), { madeHere } = await import('../src/lib/server/ai/ask/can'), { templateManifest } = await import('../src/lib/server/ai/plan')
const { saveImage } = await import('../src/lib/server/uploads')

const TOWN = 'A shooter in a ruined town. Free for all with friends, most kills in 2 minutes wins.'
const OWNER = 'make me a multiplayer cod like pvp game and last one to survive wins fee pot'
const DUOS = 'A shooter in a harbour with duo vs duo, best of 5', QUIET = 'A shooter against bots in a harbour', FLAG = 'A shooter, 5v5 search and destroy online'

const plan = (prompt: string) => planFor(prompt, { mayUseModel: false })
const blank = (): Book => ({ economy: blankEconomy(), settings: settingsSchema.parse({}) })
const formats = (s: Pick<Settings, 'match'>) => (s.match?.formats ?? []) as MatchFormat[]
const read = async (prompt: string, book = blank()) => asSaid((await plan(prompt)).together, book)
const answer = (book: Book, together: Settings['together']): Book => ({ ...book, settings: { ...book.settings, together } })
const pays = (book: Book, treasury: Partial<Economy['treasury']>): Book => ({ ...book, economy: { ...book.economy, treasury: { ...book.economy.treasury, ...treasury } } })

test('what the match and the prize say is not left behind in halves', async () => {
  const text = async (prompt: string) => { const p = await plan(prompt), a = await askWithLocks(prompt, startOf(p), { mayUseModel: false, about: aboutOf(asSaid(p.together, blank())) }); return [a.game, a.understood] }
  expect(await text('A shooter in a harbour with duo vs duo, best of 5. The winners get a part of the fee pot.')).toEqual(['A shooter in a harbour.', 'A shooter in a harbour. Duo vs duo: 2 against 2, up to 4 people. The last side that is left wins.'])
  expect((await text('A shooter in snow, best of 5 rounds duo vs duo. Dogs help you'))[0]).toBe('A shooter in snow. Dogs help you.')
  // As long as every word of it stands there, they are his own.
  expect((await text('battle royale in squads of four, last squad wins'))[1]).toContain('Battle royale in squads of four, last squad wins.')
})

describe('what the words of a description say is in the game', () => {
  test('a format, and nothing about money when nobody wrote of any', async () => {
    const { settings, economy } = await read(TOWN)
    expect(formats(settings)).toMatchObject([{ goal: { is: 'most', of: 'beaten' }, time: { minutes: 2 }, sides: { as: 'each' } }])
    expect(settings.together).toEqual({ way: 'versus' })
    expect(economy).toEqual(blankEconomy())
  })
  test('the owner of the site writes one sentence, and the last one standing gets a prize from the fees', async () => {
    const { settings, economy: { treasury: t } } = await read(OWNER)
    expect(settings.together).toMatchObject({ way: 'versus', as: 'last' })
    expect(t.matchPrize).toEqual({ share: 5, minHold: 10_000 }); expect(t.fees).toMatchObject({ prizes: 100, events: 0 })
  })
  test('nothing about others leaves a game for one player, and so does a match this game cannot play', async () => {
    for (const p of [QUIET, FLAG]) { const b = blank(); expect(await read(p, b)).toBe(b) }
    // The closest one takes a press of its own.
    expect(formats(asSaid((await plan(FLAG)).together, blank(), true).settings)).toHaveLength(1)
  })
  test('an answer always wins, "alone" too, and money the creator has set stays as it is', async () => {
    for (const way of [{ way: 'alone' }, { way: 'team' }] as const) { const b = answer(blank(), way); expect(await read(OWNER, b)).toBe(b) }
    const own = pays(blank(), { fees: { prizes: 30, events: 0, build: 0, burn: 70 }, matchPrize: { share: 2, minHold: 50_000 } })
    expect((await read(OWNER, own)).economy).toEqual(own.economy)
    expect((await read(OWNER, own)).settings.together).toMatchObject({ way: 'versus', as: 'last' })
  })
  test('another description is another game', async () => {
    const own = blank(), names = [TOWN, DUOS, QUIET, OWNER].map(async (p) => formats((await read(p, own)).settings).map((f) => f.name))
    expect(await Promise.all(names)).toEqual([['Free for all'], ['Duo vs duo'], [], []])
    expect(own).toEqual(blank())
  })
})

describe('a change on the page', () => {
  test('about something else keeps following the description', async () => {
    const { together: said } = await plan(OWNER), own = blank(), shown = asSaid(said, own)
    const next = { ...shown, economy: { ...shown.economy, items: [{ id: 'x' }] as never }, settings: { ...shown.settings, minutes: 3 as const } }
    const kept: Book = keepOpen<Book>(said, own, next)
    expect(unanswered(kept.settings)).toBe(true); expect(kept.economy.treasury).toEqual(own.economy.treasury)
    expect(kept.economy.items).toHaveLength(1); expect(kept.settings.minutes).toBe(3)
    expect(asSaid(said, kept)).toEqual(next)
    expect(asSaid((await plan(QUIET)).together, kept)).toBe(kept)
  })
  test('of the split is theirs, and the match still follows', async () => {
    const { together: said } = await plan(OWNER), own = blank(), next = pays(asSaid(said, own), { fees: { prizes: 60, events: 0, build: 0, burn: 40 } }), kept = keepOpen(said, own, next)
    expect(unanswered(kept.settings)).toBe(true); expect(kept.economy.treasury.fees.prizes).toBe(60); expect(kept.economy.treasury.matchPrize).toBeUndefined()
    expect(asSaid(said, kept)).toEqual(next)
  })
  test('that takes the prize out, or changes the match, is an answer and stays when the words change', async () => {
    const { together: said } = await plan(OWNER), own = blank(), shown = asSaid(said, own), { matchPrize: _gone, ...rest } = shown.economy.treasury
    const without: Book = keepOpen<Book>(said, own, { ...shown, economy: { ...shown.economy, treasury: rest } })
    expect(asSaid(said, without).economy.treasury.matchPrize).toBeUndefined(); expect(without.settings.together).toMatchObject({ way: 'versus', as: 'last' })
    const town = (await plan(TOWN)).together, two = asSaid(town, own), [f] = formats(two.settings)
    const longer = keepOpen(town, own, { ...two, settings: withFormats(two.settings, [{ ...f!, time: { minutes: 5, up: 'best' } }]) })
    expect(formats(asSaid((await plan(DUOS)).together, longer).settings)).toMatchObject([{ name: 'Free for all', time: { minutes: 5 } }])
  })
  test('what only a model found takes a press', async () => {
    const { together: said } = await plan(DUOS), guess = said!.parts[0]!
    expect(asSaid({ parts: [], not: [] }, blank())).toEqual(blank())
    expect(formats(keepOpen(null, blank(), withPart(guess, blank())).settings)).toHaveLength(1)
  })
})

describe('the question on the create page', () => {
  const html = async (prompt: string, own: Book) => { const p = await plan(prompt); return renderToStaticMarkup(createElement(TogetherQuestion, { said: p.together, plays: p, book: asSaid(p.together, own), own, onTake: () => {}, onPlan: () => {} })) }
  const text = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')
  test('says that it is in the game, with nothing left to press', async () => {
    const page = text(await html(TOWN, blank()))
    expect(page).toContain('From your description, and in your game'); expect(page).not.toMatch(/None of this is in your game|Use it|Without an answer/)
    expect(text(await html(OWNER, blank()))).toContain('Whoever wins a match gets up to 5% of the prize pot.')
  })
  test('has "alone" one press away, and says then what the description still says', async () => {
    expect(await html(TOWN, blank())).toMatch(/value="alone"/)
    const page = text(await html(TOWN, answer(blank(), { way: 'alone' })))
    expect(page).toContain('None of this is in your game yet.'); expect(page).toContain('The game stays for one player.'); expect(page).not.toContain('and in your game')
  })
  test('the summary names it', async () => {
    const p = await plan(TOWN), o = await plan(OWNER)
    expect(meetWords(asSaid(p.together, blank()).settings, p)).toBe('Free for all, up to 24')
    expect(togetherWords(asSaid(o.together, blank()).settings.together, o.rooms)).toMatch(/last one standing/i)
  })
})

describe('a launch without any press about it', () => {
  let logo = ''
  beforeAll(async () => { logo = await saveImage(await sharp({ create: { width: 200, height: 200, channels: 3, background: '#2a9fd6' } }).png().toBuffer(), { width: 512, height: 512 }) })
  beforeEach(() => { for (const t of ['asks', 'rate_limits', 'plans', 'kv']) D.run(`DELETE FROM ${t}`) })
  const draft = (prompt: string, more: Partial<Draft> = {}): Draft => ({ name: 'Mall Watch', symbol: 'MALL', description: '', links: {}, builder: 'claude', higgsfield: false, plugins: {}, logo, prompt, ...blank(), ...more } as Draft)
  const launched = async (prompt: string, more?: Partial<Draft>) => { const row = gameById((await prepareLaunch(draft(prompt, more), wallet(), 0n)).gameId)!; return { settings: JSON.parse(row.settings) as Settings, economy: JSON.parse(row.economy) as Economy } }

  test('has the match of its description in it', async () => {
    const { settings } = await launched(TOWN), [f] = formats(settings)
    expect(formats(settings)).toHaveLength(1); expect(linesOf(f!).join(' ')).toMatch(/Most beaten rivals wins\..*2 minutes\./)
    expect(settings.together).toEqual({ way: 'versus' })
  })
  test('the example of the owner: the last one standing wins, and the fees fill the pot that pays them', async () => {
    const { settings, economy: { treasury: t } } = await launched(OWNER)
    expect(settings.together).toMatchObject({ way: 'versus', as: 'last' }); expect(t.matchPrize).toEqual({ share: 5, minHold: 10_000 }); expect(t.fees.prizes).toBe(100)
  })
  test('the winner and the buybacks share the fees when the sentence names both', async () => {
    const { settings, economy: { treasury: t } } = await launched(`${OWNER}. Use 30% of the fees for buybacks every hour`)
    expect(settings.together).toMatchObject({ way: 'versus', as: 'last' })
    expect([t.matchPrize, t.fees, t.buybacks]).toMatchObject([{ share: 5 }, { burn: 30, prizes: 70, events: 0 }, [{ on: 'minutes', every: 60 }]])
  })
  test('"alone" is an answer, and there is no prize for a match nobody can win', async () => {
    const { settings, economy } = await launched(TOWN, answer(blank(), { way: 'alone' }))
    expect(settings.together).toEqual({ way: 'alone' }); expect(settings.match).toBeUndefined(); expect(economy.treasury.matchPrize).toBeUndefined()
  })
  test('changed words change it, and quiet ones leave a game for one player', async () => {
    expect(formats((await launched(DUOS)).settings)).toMatchObject([{ sides: { as: 'equal', of: 2, count: 2 }, rounds: { of: 5 } }])
    const { settings } = await launched(QUIET)
    expect([settings.together, settings.match]).toEqual([undefined, undefined])
  })
  test('a match this game cannot play still has to be settled first', async () => {
    await expect(launched(FLAG)).rejects.toMatchObject({ status: 409, code: 'open_wish' })
  })
})

describe('what is understood and asked follows the match', () => {
  const ask = async (prompt: string) => { const p = await plan(prompt); return askWithLocks(prompt, startOf(p), { mayUseModel: false, about: aboutOf(asSaid(p.together, blank())) }) }
  test('most kills in 2 minutes is no last one standing game, and nobody asks how it ends', async () => {
    const a = await ask(TOWN)
    expect(a.understood).not.toMatch(/last one standing/i); expect(a.understood).toMatch(/most kills in 2 minutes wins/); expect(a.game).not.toMatch(/last one standing/i)
    expect(a.questions.map((q) => q.topic)).not.toContain('end'); expect(a.questions.map((q) => q.text).join(' ')).not.toMatch(/end\?|round|how long/i)
    expect(openIn(a, {})).toEqual([])
  })
  test('the example of the owner leaves nothing to settle, and a battle royale is still called one', async () => {
    const a = await ask(OWNER)
    expect(openIn(a, {})).toEqual([]); expect(a.questions.map((q) => q.topic)).not.toEqual(expect.arrayContaining(['end'])); expect(a.questions.map((q) => q.topic)).not.toContain('play')
    expect((await ask('battle royale in squads of four, last squad wins')).understood).toMatch(/^A last one standing game/)
  })
  test('words that the text about the game leaves out come back as the match', async () => {
    expect((await ask(DUOS)).understood).toMatch(/Duo vs duo: 2 against 2/)
    expect((await ask(QUIET)).questions.map((q) => q.topic)).toContain('end')
  })
  test('a model is told, and a question about it does not count', () => {
    const m = templateManifest('fps'), d = deskFor(TOWN, { template: 'fps', close: false }, m.moments, madeHere(m))
    expect(systemPrompt(d, ['must'])).toMatch(/Never ask how a match or round ends/); expect(systemPrompt(d, ['must'])).toContain('Free for all: ')
    const q = (question: string) => checkQuestions([{ topic: 'must', question, answers: [{ text: 'Four', line: 'There are four of them.' }, { text: 'Eight', line: 'There are eight of them.' }], after_topic: '', after_answers: [] }], d, ['must']).questions.length
    for (const t of ['How many players are in a match?', 'How does a round end?', 'How many teams should there be?', 'How long is a round?']) expect([t, q(t)]).toEqual([t, 0])
    expect(q('What kind of guns should there be?')).toBe(1)
  })
})
