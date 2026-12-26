import { describe, expect, test, vi } from 'vitest'
import { answer, briefOf, isLock, moveOn, openQuestions, paysMatches, type Talk } from '../src/lib/brief'
import { withMatch } from '../src/components/together/words'
import { aboutOf, openIn } from '../src/lib/lock'
import { blankEconomy } from '../src/lib/rules'
import { settingsSchema, type Draft } from '../src/lib/types'
import { kit, wallet } from './kit'

// The lock of a launch and playing together were made side by side. What whoever wins a match can really get keeps no coin
// from being launched, and "the winner gets the whole pot" does until its creator has said what comes instead.

const program = vi.hoisted(() => ({ there: true }))
vi.mock('../src/lib/server/env', async (real) => { const e = await real<typeof import('../src/lib/server/env')>(); return { ...e, roomsAt: () => (program.there ? { url: 'http://localhost:1', mac: () => '' } : null) } })
await kit('lock-together')
const { wishesOf } = await import('../src/lib/server/ai/ask/locks')
const { askWithLocks, checkLock, openRequest, startOf } = await import('../src/lib/server/ai/lock')
const { planFor, templateManifest } = await import('../src/lib/server/ai/plan')
const { madeHere } = await import('../src/lib/server/ai/ask/can')

const racer = templateManifest('racer')

const PART = [
  'A race for up to 8 people, the winner of every race gets 5% of the prize pot.', 'Night street race against real players. Whoever wins gets part of the prize pot.', 'A kart race against my friends online. The winner of a race wins 2% of the pot.',
]
const WHOLE = ['A kart race against other players. The winner gets the fee pot.', 'make me a racing game against others online and the winner takes the pot', 'Multiplayer kart racing, winner takes all.', 'A race against other players, the winner gets 60% of the prize pot.']

const plan = (prompt: string) => planFor(prompt, { mayUseModel: false })
const read = async (prompt: string, about?: Parameters<typeof askWithLocks>[2]['about']) => askWithLocks(prompt, startOf(await plan(prompt)), { mayUseModel: false, about })
const draft = (prompt: string, more: Partial<Draft> = {}): Partial<Draft> & Pick<Draft, 'prompt' | 'start' | 'brief'> => ({ prompt, start: undefined, brief: undefined, name: 'Brass Karts', description: 'Karts in a harbour.', economy: blankEconomy(), settings: settingsSchema.parse({}), ...more })
const launch = async (d: ReturnType<typeof draft>) => checkLock(d, await plan(d.prompt), wallet())
const taken = async (prompt: string) => {
  return withMatch((await plan(prompt)).together, { economy: blankEconomy(), settings: settingsSchema.parse({}) })
}

describe('what a match can pay', () => {
  test.each(PART)('%s', async (prompt) => {
    expect(wishesOf(prompt, false, racer)).toEqual([])
    await expect(launch(draft(prompt))).resolves.not.toThrow()
    // As a line for the AI it is still none, because the AI builds no prize.
    expect(wishesOf(prompt, true, racer).map((w) => w.id)).toEqual(['pot'])
  })
  test('and where nobody can play together it is a wish like any other', () => {
    for (const prompt of PART) expect(wishesOf(prompt, false, { ...racer, rooms: [] }).map((w) => w.id)).toEqual(expect.arrayContaining(['together', 'pot']))
  })
})

describe('the whole pot', () => {
  test.each([
    'Ich will ein Ballerspiel wie Call of Duty wo man online gegen andere spielt, und wer als letzter übrig bleibt kriegt die Gebühren aus dem Topf',
    'Mach ein Kriegsspiel, in dem Spieler online aufeinander schießen, und der Letzte der noch steht holt sich den Topf',
    'Bau mir sowas wie Battlefield, online gegen echte Menschen, Gewinner kriegt den Preispool', 'fps where last dude standing eats the whole fee pot', 'last player alive gets the prize pool, pvp',
    'un jeu de tir en ligne contre d’autres joueurs, le dernier en vie gagne les frais', 'quiero un juego de disparos online contra otros, el ultimo que quede vivo se lleva las comisiones', 'um jogo de tiro online contra outros, o ultimo vivo ganha as taxas',
  ])('is held in other words and languages too: %s', (prompt) => {
    expect(wishesOf(prompt, false, templateManifest('fps')).map((w) => w.id)).toEqual(['pot'])
  })
  test.each(WHOLE)('is asked about, and one press settles it: %s', async (prompt) => {
    const ask = await read(prompt)
    expect(ask.wishes!.map((w) => w.id)).toEqual(['pot'])
    await expect(launch(draft(prompt))).rejects.toMatchObject({ code: 'open_wish' })
    let talk: Talk = { ...moveOn(null, prompt, ask) }
    const [q] = openQuestions(talk).filter(isLock)
    expect(q!.answers.map((a) => a.id)).toEqual(['match', 'a1', 'a2', 'out'])
    expect(q!.answers[0]!.text).toBe('Whoever wins a match gets up to 5% of it')
    talk = answer(talk, { question: q!, pick: 'match' })
    expect(paysMatches(talk)).toBe(true)
    expect(openIn(talk.ask, { not: briefOf(talk).not })).toEqual([])
    await expect(launch(draft(prompt, { brief: briefOf(talk), ...await taken(prompt) }))).resolves.not.toThrow()
  })
  test.each(WHOLE)('and money comes into that pot, or the winner would get nothing: %s', async (prompt) => {
    const { economy } = await taken(prompt), { fees, shop } = economy.treasury
    expect(fees.prizes + shop.prizes).toBeGreaterThan(0)
    // Whoever has divided it already keeps that.
    const own = { ...blankEconomy().treasury, fees: { prizes: 30, events: 0, build: 70, burn: 0 } }
    expect(withMatch((await plan(prompt)).together, { economy: { ...blankEconomy(), treasury: own }, settings: settingsSchema.parse({}) }).economy.treasury.fees).toEqual(own.fees)
  })
  test('"Use it" under the question settles it as well, and taking it out opens it again', async () => {
    const [prompt] = WHOLE, book = await taken(prompt!), d = draft(prompt!, book)
    expect(book).toMatchObject({ settings: { together: { way: 'versus', as: 'race' } }, economy: { treasury: { matchPrize: { share: 5, minHold: 10_000 } } } })
    expect(aboutOf(d).matches).toBe(true)
    expect((await read(prompt!, aboutOf(d))).questions.filter(isLock)).toEqual([])
    await expect(launch(d)).resolves.not.toThrow()
    // A prize that nobody can win is none.
    const alone = draft(prompt!, { ...book, settings: { ...book.settings, together: { way: 'alone' } } })
    expect(aboutOf(alone).matches).toBeUndefined()
    await expect(launch(alone)).rejects.toMatchObject({ code: 'open_wish' })
  })
  test('what buyers read may still not promise it', async () => {
    const [prompt] = WHOLE, d = draft(prompt!, { ...await taken(prompt!), description: 'The winner takes the whole pot.' })
    const [q] = (await read(prompt!, aboutOf(d))).questions.filter(isLock)
    expect(q).toMatchObject({ cannot: 'pot', where: expect.stringContaining('Everybody reads that as a promise') })
    await expect(launch(d)).rejects.toMatchObject({ code: 'open_wish' })
  })
  test('paying to join is refused here too', async () => {
    const ask = await read('Kart race against other players. Everybody pays an entry fee of 100 coins and the winner gets 5% of the prize pot.')
    expect(ask.wishes!.map((w) => w.id)).toContain('entry')
  })
})

test('a site without a program: nobody plays together, whatever the game could do', async () => {
  expect(openRequest('Let me race against my friends', [], madeHere(racer))).toBeUndefined()
  program.there = false
  try {
    expect(madeHere(racer).rooms).toEqual([])
    expect(openRequest('Let me race against my friends', [], madeHere(racer))?.id).toBe('together')
    for (const prompt of PART) {
      expect((await read(prompt)).wishes!.map((w) => w.id)).toContain('together')
      await expect(launch(draft(prompt))).rejects.toMatchObject({ code: 'open_wish' })
    }
    expect(JSON.stringify(await read(WHOLE[0]!))).not.toContain('wins a match')
  } finally { program.there = true }
})

describe('sides larger than a game has places for', () => {
  test.each([['a football match, eleven against eleven', '5 v 5'], ['7v7 football online', '5 v 5'], ['cars play football 6 against 6', '4 v 4']])('%s: what comes closest is offered, and nobody is told it is what they wrote', async (prompt, name) => {
    const ask = await read(prompt)
    expect(ask.wishes!.map((w) => w.id)).toEqual(['format'])
    await expect(launch(draft(prompt))).rejects.toMatchObject({ code: 'open_wish' })
    const part = (await plan(prompt)).together!.parts.find((p) => p.take === 'format')!
    expect(part).toMatchObject({ near: true, format: { name } })
  })
  test('five against five football is simply played', async () => {
    expect((await read('football, five against five, with my friends')).wishes).toEqual([])
  })
})
