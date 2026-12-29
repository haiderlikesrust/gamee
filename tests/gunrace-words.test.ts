import { mkdtempSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { answer, briefOf, isLock, moveOn, questionsOf, type Given, type Question, type Talk } from '../src/lib/brief'
import { openIn } from '../src/lib/lock'
import type { Part } from '../src/lib/parts'

// It is released. What a site shows that hides it is still tested, for the next game that is made this way.
vi.mock('../src/lib/types', async (real) => ({ ...(await real<typeof import('../src/lib/types')>()), TEST_GAMES: ['gunrace'] }))

// The armed race in words: which prompts land there, that a site which hides it reads every prompt as before, what it
// cannot do, and the line about building blocks. No model and no browser.

Object.assign(process.env, { DATA_DIR: mkdtempSync(path.join(os.tmpdir(), 'ploot-gunrace-')), AI_MODE: 'demo', CHAIN_MODE: 'demo', PLOOT_TEST_GAMES: 'gunrace' })
const { kindInWords, mixSaid, planFor, templateFromWords, templateManifest } = await import('../src/lib/server/ai/plan')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { missingKind } = await import('../src/lib/server/ai/ask/kinds')
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { askWithLocks, openLines, startOf } = await import('../src/lib/server/ai/lock')
const { CAN, cannotIn, cannotSay, madeHere } = await import('../src/lib/server/ai/ask/can'), { LOCKS } = await import('../src/lib/server/ai/ask/locks')
const { HARD, KINDS, LENGTH, moodFor } = await import('../src/lib/server/ai/ask/bank')
const { NO_BLOCK, partsRead, partsSaid } = await import('../src/lib/server/ai/ask/parts')
const { wantedIn } = await import('../src/lib/parts')
const { PartsLine } = await import('../src/app/create/parts-line')
const { endsItself, needsComputer, sellsNothing } = await import('../src/lib/base-limits')
const hide = () => { delete process.env.PLOOT_TEST_GAMES }
afterEach(() => { process.env.PLOOT_TEST_GAMES = 'gunrace'; process.env.PARTS = 'off' })

/** With guns, and what each of them meant before there was an armed race. */
const ARMED: [prompt: string, before: string][] = [
  ['a realistic race with machine guns', 'motorsport'], ['Realistic racing game where you shoot the other cars', 'motorsport'], ['A realistic car race. Every car has a machine gun on the bonnet.', 'motorsport'],
  ['armed supercar racing on a coast road', 'motorsport'], ['Supercars with machine guns racing each other above the sea', 'racer'], ['race and shoot on a coast road', 'racer'], ['a racing simulator with weapons', 'motorsport'],
  ['realistisches Rennspiel mit Waffen', 'motorsport'], ['una carrera realista con armas', 'motorsport'], ['super realistic racing game, two laps, and I want guns on the cars', 'motorsport'],
]
const OTHERS: [prompt: string, template: string, second?: string][] = [
  ['a realistic race without guns', 'motorsport'], ['realistic racing, no weapons, only driving', 'motorsport'], ['a realistic car race that begins with a starting gun', 'motorsport'], ['a realistic racing game with supercars', 'motorsport'],
  ['mad max karts', 'racer', 'fps'], ['kart racing with guns', 'racer', 'fps'], ['Race karts through a harbour at night. Every kart has a gun on the roof, so you shoot the other drivers', 'racer', 'fps'], ['realistic kart racing with guns', 'racer', 'fps'],
  ['a first person shooter in a town', 'fps'], ['a drift racing game', 'racer'], ['a car football game with rockets', 'carball'],
]

describe('visible', () => {
  test.each(ARMED)('%s', async (prompt) => {
    expect(templateFromWords(prompt)).toEqual({ template: 'gunrace', clear: true }); expect(kindInWords(prompt)).toBe('gunrace'); expect(mixSaid(prompt)).toBeNull()
    const plan = await planFor(prompt, { mayUseModel: false })
    expect(plan).toMatchObject({ template: 'gunrace', fit: 'good', rooms: [] }); expect(plan.mix).toBeUndefined(); expect(plan.economy.items).toEqual([])
    expect(await missingKind(prompt)).toBeNull()
  })
  test.each(OTHERS)('%s stays where it was', async (prompt, template, second) => {
    const plan = await planFor(prompt, { mayUseModel: false })
    expect([plan.template, plan.mix?.second]).toEqual([template, second])
  })
  test('a game of chess is refused as before', async () => { expect((await missingKind('a game of chess'))?.why).toBe('kind') })
})

describe('hidden', () => {
  test.each(ARMED)('%s means what it meant', (prompt, before) => { hide(); expect(templatesOnDisk()).not.toContain('gunrace'); expect(templateFromWords(prompt).template).toBe(before) })
  test.each(OTHERS)('%s as well', async (prompt, template, second) => { hide(); const plan = await planFor(prompt, { mayUseModel: false }); expect([plan.template, plan.mix?.second]).toEqual([template, second]) })
})

describe('what it cannot do', () => {
  const m = templateManifest('gunrace'), found = (text: string, line = false) => cannotIn(text, line, 'real', 'gunrace').map((f) => f.id).filter((id) => CAN[id].only)
  test.each([
    ['a realistic race with guns and nitro', 'armed-extras'], ['a realistic race with guns and ammo crates on the road', 'armed-extras'], ['armed cars racing with pit stops', 'armed-extras'], ['armed racing with points for drifting', 'armed-extras'],
    ['a realistic race with homing missiles', 'armed-gun'], ['armed racing where you upgrade your guns', 'armed-gun'], ['armed racing, the last car standing wins', 'armed-out'],
    ['armed racing at night in the rain', 'race-sky'], ['armed racing through the desert', 'race-road'], ['armed trucks', 'race-ride'], ['armed racing with 20 cars', 'race-field'], ['armed racing with a garage', 'race-tune'],
  ])('%s', (text, id) => { expect(found(text)).toContain(id); expect(CAN[id as keyof typeof CAN].says.length).toBeGreaterThan(40) })
  test('what it has is not one of them, and the plain race still has no weapons', () => {
    for (const text of ['a realistic race with machine guns', 'shoot the rivals, their armour breaks and the cars are damaged', 'ammunition runs out', 'eight cars and five laps', 'my car is gold', 'beaten rivals come back']) expect(found(text), text).toEqual([])
    expect(cannotIn('a realistic race with guns', false, 'real', 'motorsport').map((f) => f.id)).toContain('race-arms')
    for (const id of ['armed-gun', 'armed-out', 'armed-extras']) expect(cannotIn('rockets, the last car standing, nitro and pit stops', false, 'real', 'motorsport').map((f) => f.id)).not.toContain(id)
  })
  test('what we say and offer ourselves is not one of them', () => {
    const a = askFromWords('a realistic race with machine guns', { template: 'gunrace', close: true }, m.moments, m), k = KINDS.gunrace
    expect(a.kind).toBe('gunrace'); expect(a.questions.length).toBeGreaterThan(2)
    for (const [, ...answers] of [k.play, k.end, k.must, k.place, moodFor('real'), HARD, k.long ?? LENGTH]) for (const [text, line] of answers) expect(found(`${text}. ${line}`, true), line).toEqual([])
    for (const [id, l] of Object.entries(LOCKS)) if (/^(?:armed|race)-/.test(id) && !['race-arms', 'race-damage'].includes(id)) for (const [text, line] of l.ways ?? []) expect(found(`${text}. ${line}`, true), line).toEqual([])
  })
  test('a wish that cannot be holds the launch up until it is settled, and then nothing is open', async () => {
    const text = 'a realistic race with guns, nitro and homing rockets against my friends', plan = await planFor(text, { mayUseModel: false }), made = madeHere(m), a = await askWithLocks(text, startOf(plan), { mayUseModel: false })
    expect(a.wishes!.map((w) => w.id).toSorted()).toEqual(['armed-extras', 'armed-gun', 'together'])
    expect(a.wishes!.find((w) => w.id === 'together')!.says).toBe('This race is for one player, against up to seven computers. Racing other people with guns is not possible yet.')
    for (const how of [(q: Question) => ({ pick: q.answers[0]!.id }), () => ({ you: true })] as ((q: Question) => Omit<Given, 'question'>)[]) {
      let t: Talk = moveOn(null, text, a)
      for (const q of questionsOf(t).filter(isLock)) t = answer(t, { question: q, ...how(q) })
      const brief = briefOf(t)
      expect(openIn(a, { not: brief.not })).toEqual([]); expect(openLines(brief, undefined, text, made)).toEqual([])
    }
    expect(openIn(await askWithLocks('a realistic race with machine guns', { template: 'gunrace', close: true }, { mayUseModel: false }), {})).toEqual([])
    expect(cannotSay('There is nitro on the road.', 'real', [], 'gunrace')?.id).toBe('armed-extras')
  })
  test('a computer only, no shop, and it ends by itself', () => { expect([needsComputer('gunrace'), sellsNothing('gunrace'), endsItself('gunrace')]).toEqual([true, true, true]) })
})

describe('the line about building blocks', () => {
  const part = (id: string, name: string, words: string[], o: Partial<Part> = {}): Part => ({ id, v: 1, name, what: name, from: 'own', files: [`${id}.js`], how: 'take', look: ['real'], tried: ['fps'], needs: [], gives: [], holds: [], params: {}, dials: [], moments: [], prove: null, points: { second: 0, run: 0 }, cost: 1, matches: true, touch: true, words, use: [], close: [], mistakes: '', ...o })
  const guns = part('guns', 'Guns', ['guns?'], { how: 'set', from: 'fps' }), carGun = part('car-gun', 'Shoot from the car', ['shoot(?:s|ing)? from (?:the|a) car'], { how: 'set', from: 'gunrace', tried: ['gunrace'], matches: false, touch: false })
  const all = [part('carry', 'Carry a case', ['(?:carry|steal)(?:s|ing)? (?:a|the) case']), part('charge', 'Place a charge', ['place a charge']), guns, carGun]
  const from: Parameters<typeof partsSaid>[1] = { template: 'fps', look: 'real', rooms: [] }, read = (text: string, o: object = {}) => partsRead(text, { ...from, ...o }, all, [guns])
  test('what is ready, what does not work here, and what has to be built', () => {
    expect(read('A shooter with guns where you carry a case, place a charge and swing on a grappling hook')).toEqual({
      ready: 'Ready for this game: carry a case, place a charge.', no: [], build: 'We do not have a ready block for a grappling hook. The AI builds it for you after the first version and tests it.' })
    expect(read('A shooter with a jetpack and a grappling hook, shooting from the car')).toEqual({
      no: ['Shoot from the car: this does not work in the shooter. This one has it: the armed race.'], build: 'We do not have a ready block for a grappling hook and a jetpack. The AI builds them for you after the first version and tests them.' })
    hide(); expect(read('A shooter, shooting from the car')).toBeUndefined()
  })
  test('nothing is said about what is not wanted, what is in the game already, what cannot be, and a second game', () => {
    for (const text of ['a shooter with guns', 'a shooter in the snow', 'A shooter without a grappling hook', 'Never carry a case', 'no jetpacks']) expect(read(text), text).toBeUndefined()
    expect(read('steal the case', { mix: { main: 'fps', second: 'gunrace', fit: 'some' } })?.ready).toBe('Ready for this game: carry a case.')
    expect(read('shooting from the car', { mix: { main: 'fps', second: 'gunrace', fit: 'some' } })).toBeUndefined()
  })
  test('every name fits into the sentence, and every pattern finds something', () => {
    for (const b of NO_BLOCK) expect(() => new RegExp(b.words.join('|')), b.id).not.toThrow()
    for (const [text, id] of [['swing with a grappling hook', 'hook'], ['fly with your jet pack', 'jetpack'], ['slow down time', 'slow'], ['turn invisible', 'invisible'], ['rescue the hostages', 'hostage'], ['hack into the terminal', 'hacking'], ['walls that can be destroyed', 'walls'], ['pilot a small drone', 'drone']]) expect(wantedIn(text!, NO_BLOCK as readonly Part[]).map((b) => b.id), text).toEqual([id])
  })
  test('only while the setting PARTS is on', async () => {
    const text = 'A shooter with a grappling hook'
    expect(partsSaid(text, from)).toBeUndefined(); expect(await planFor(text, { mayUseModel: false })).not.toHaveProperty('parts')
  })
  test('on the page it is one box of sentences, and nothing at all without parts', () => {
    const html = (parts: Parameters<typeof PartsLine>[0]['parts']) => renderToStaticMarkup(createElement(PartsLine, { parts }))
    expect(html(undefined)).toBe('')
    const said = read('Carry a case, swing on a grappling hook')!
    expect(html(said)).toContain(said.ready); expect(html(said)).toContain(said.build)
  })
})
