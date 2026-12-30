import { describe, expect, test } from 'vitest'
import { alsoWanted, answer, briefOf, coinLinesOf, fittingBrief, linesOf, moveOn, notesOf, offersOf, openQuestions, questionsOf, strayEdits, type Talk } from '../src/lib/brief'
import type { Moment, TemplateId } from '../src/lib/types'
import { draftSchema } from '../src/lib/types'

process.env.AI_MODE ??= 'demo'
const { askFromWords } = await import('../src/lib/server/ai/ask')
const { cannotIn, cannotSay } = await import('../src/lib/server/ai/ask/can')
const { coinsSaid } = await import('../src/lib/server/ai/ask/coins')
const { linesIn, sayAgain, wishesIn } = await import('../src/lib/server/ai/ask/wishes')
const { settleBrief } = await import('../src/lib/server/brief')

// Six people who write differently, by the words alone: what they are asked, what is said back to them, and what the
// builder is held to in the end. Each of them lost something once.

const MOMENTS: Moment[] = [{ key: 'boss-beaten', label: 'a boss is beaten' }, { key: 'wave-cleared', label: 'a wave is cleared' }]
const ask = (prompt: string, template: TemplateId = 'fps', close = false) => askFromWords(prompt, { template, close }, MOMENTS)
const talk = (prompt: string, template?: TemplateId) => moveOn(null, prompt, ask(prompt, template))
const asked = (t: Talk) => questionsOf(t).map((q) => q.id)
const give = (t: Talk, id: string, text: string) => { const q = questionsOf(t).find((x) => x.id === id)!; return answer(t, { question: q, pick: q.answers.find((a) => a.text === text)!.id }) }
/** Taps the first answer to everything. */
const through = (t: Talk) => { for (let q; (q = openQuestions(t)[0]);) t = answer(t, { question: q, pick: q.answers[0]!.id }); return t }

const PAGE = `NIGHT SHIFT AT THE AQUARIUM
A first-person horror game. You are the night guard of a huge old aquarium in a storm.

How it plays:
- You walk through dark glass tunnels with a flashlight, and you hide in lockers.
- There are five fuse boxes. When all five are repaired the main door opens and you win.

Look and sound:
- No music, only pumps, dripping water and the storm.

Rules:
1. A run takes about 8 minutes. It starts easy and gets harder with every fuse.
2. The guard must be a woman called Mara, about 60, with a limp.
3. No blood, no jumpscares in the first minute, no guns.
4. The three fastest of every week win coins.
5. The map has to have a gift shop with shark hats.`

describe('in a hurry', () => {
  test('four words: five questions, and one more at most', () => {
    const t = talk('zombie game with guns')
    expect(asked(t)).toEqual(['play', 'end', 'coins', 'must', 'place'])
    expect(asked(give(t, 'coins', 'Everybody who reaches a goal'))).toEqual(['play', 'end', 'coins', 'goal', 'must', 'place'])
  })
  test('the goals of a game that is another kind are not sold as theirs', () => {
    expect(ask('cat runs from dogs', 'runner').questions.find((q) => q.id === 'goal')!.text).toMatch(/starts with these/)
    expect(ask('jump and run game', 'runner', true).questions.find((q) => q.id === 'goal')!.text).toBe('Which goal should pay coins?')
  })
  test.each([
    ['among us game', 'other'], ['a love story', 'other'], ['snowboard down a volcano', 'other'], ['piratas que buscan tesoros', 'other'],
    ['pirate ship battles', 'tanks'], ['basketball', 'other'], ['escape room', 'horror'],
  ])('no kind of game is claimed that was not meant: %s', (prompt, kind) => {
    const a = ask(prompt)
    expect(a.kind).toBe(kind)
    expect(a.understood).not.toMatch(/farming|obstacle|racing|tank battle|football|jumping game/i)
  })
  test('one thing the player does is enough, when we have nothing better to ask than "what do they do"', () => {
    expect(asked(talk('ein hund jagt den postboten', 'runner'))).not.toContain('play')
    expect(asked(talk('un pollo q cruza la calle', 'runner'))).not.toContain('play')
  })
})

describe('a page of exact wishes', () => {
  const a = ask(PAGE)
  test('is asked nothing', () => expect(a.questions).toEqual([]))
  test('every line lands where it belongs, without its bullet and without the headings', () => {
    expect(a.must.map((m) => m.text)).toEqual(['The guard must be a woman called Mara, about 60, with a limp.', 'The map has to have a gift shop with shark hats.'])
    expect(a.must.map((m) => m.step)).toEqual(['core', 'world'])
    expect(a.never).toEqual(['Music.', 'Blood.', 'Jumpscares in the first minute.', 'Guns.'])
    expect(a.coins).toEqual(['The three fastest of every week win coins'])
    expect(a.offers).toEqual([{ kind: 'contest', every: 'week', winners: 3, name: 'Best of the week' }])
    expect(a.game).not.toMatch(/^- |\n|How it plays|Mara|win coins/)
    expect(a.game).toContain('There are five fuse boxes.')
    expect(a.game).toMatch(/pumps, dripping water/)
  })
  test('nothing is swallowed when there are many lines, and what has no room as a line stays in the text', () => {
    const many = `A garden game. ${Array.from({ length: 15 }, (_, i) => `Tree ${i + 1} must have fruit.`).join(' ')} ${Array.from({ length: 10 }, (_, i) => `No bugs of kind ${'abcdefghij'[i]}.`).join(' ')}`
    const b = ask(many, 'runner')
    const all = [b.game, ...b.must.map((m) => m.text), ...b.never].join(' ')
    for (let i = 1; i <= 15; i++) expect(all).toContain(`Tree ${i} must have fruit.`)
    for (const k of 'abcdefghij') expect(all).toMatch(new RegExp(`bugs of kind ${k}\\.`, 'i'))
    // Every answer still has its line.
    const brief = briefOf(through(moveOn(null, many, b)))
    expect(brief.must.length).toBeLessThanOrEqual(12)
    for (const q of b.questions.filter((x) => !['coins', 'never', 'clash'].includes(x.topic) && !x.after)) expect(brief.must.map((m) => m.text)).toContain(q.answers[0]!.line)
  })
  test('a text that does not fit ends with a whole sentence', () => {
    const long = `A game in a mill. ${Array.from({ length: 60 }, (_, i) => `The wheel number ${i} turns.`).join(' ')}`
    expect(ask(long).game).toMatch(/turns\. \.\.\.$/)
    expect(ask(long).understood.length).toBeLessThanOrEqual(280)
  })
})

describe('not in English, and with mistakes', () => {
  const ES = 'ola quiero un juego de carreras de motos por la playa, los jugadores esquiban tiburones q saltan del agua, sin sangre porfa, y el mas rapido de cada dia gana monedas'
  test('Spanish: only what is open is asked, and what is said about coins and blood is kept', () => {
    const t = talk(ES, 'racer')
    expect(asked(t)).toEqual(['end'])
    expect(t.ask).toMatchObject({ kind: 'bikerace', never: ['Sangre.'], coins: ['el mas rapido de cada dia gana monedas'], offers: [{ every: 'day', winners: 1 }] })
    expect(t.ask.understood).not.toMatch(/ola|quiero|porfa/)
  })
  test('German: playing online with friends is not possible, and does not stay in the text', () => {
    const t = talk('ich will ein spiel wo mann als hund den postboten jagt durch die stad, es soll lustig sein und mann verliehrt wenn man 3 mal getretten wird. mit freunden zusammen online währe geil', 'runner')
    expect(asked(t)).toEqual(['together', 'coins', 'must'])
    expect(t.ask.game).not.toMatch(/online|freunde|geil/)
    expect(t.ask.game).toMatch(/^Ein spiel wo mann als hund/)
  })
  test.each(['les trois meilleurs de chaque semaine gagnent des pièces', 'die drei besten jeder woche gewinnen münzen', 'os três melhores da semana ganham moedas'])('who earns coins: %s', (s) => {
    expect(ask(`Un jeu. ${s}.`).settled).toContain('coins')
    expect(ask(`Un jeu. ${s}.`).offers).toMatchObject([{ every: 'week', winners: 3 }])
  })
})

describe('somebody who contradicts themselves', () => {
  const CONTRA = 'A calm relaxing horror shooter without any weapons. It is very easy but super hard. Single player with my friends. No enemies, and you kill as many enemies as you can.'
  const t = talk(CONTRA)
  test('is asked which one counts, and until then neither is a line', () => {
    expect(asked(t)).toEqual(['together', 'clash', 'end', 'coins', 'hard'])
    expect(t.ask.never).toEqual(['Weapons.'])
    expect(t.ask.game).not.toMatch(/enemies|easy|friends|weapons/i)
  })
  test('each answer brings what they wrote', () => {
    const no = briefOf(give(t, 'clash', 'No enemies at all'))
    expect(no.never).toEqual(['Enemies.', 'Weapons.'])
    const yes = briefOf(give(t, 'clash', 'With enemies'))
    expect(yes.never).toEqual(['Weapons.'])
    expect(yes.must.map((m) => m.text)).toContain('You kill as many enemies as you can.')
  })
  test('the question goes with the contradiction, and so does its answer', () => {
    const next = 'A calm horror game. No enemies.'
    const after = moveOn(give(t, 'clash', 'With enemies'), next, ask(next))
    expect(asked(after)).not.toContain('clash')
    expect(briefOf(after).never).toEqual(['Enemies.'])
    expect(briefOf(after).must.map((m) => m.text).join()).not.toMatch(/enemies/)
  })
  test.each(['It starts easy and gets harder.', 'Easy to learn, hard to master.', 'No guns, and you throw pillows.', 'Without falling, you jump over the lava and never fall.'])('no contradiction: %s', (s) => {
    expect(asked(talk(`A game in a castle. ${s}`))).not.toContain('clash')
    expect(ask(`A game in a castle. ${s}`).questions.find((q) => q.id === 'hard')?.text ?? '').not.toMatch(/Which one counts/)
  })
  test('what they wrote by hand is offered again when the description changes, and never gone', () => {
    let mine = talk('A shooter in an old mall. The hero must be a cat.')
    mine = { ...mine, edits: { game: { of: mine.ask.game, text: 'A quiet shooter in a mall of mirrors.' }, [`t:${mine.ask.must[0]!.text}`]: { of: mine.ask.must[0]!.text, text: 'The hero is a cat with one eye.', side: 'must' } } }
    expect(linesOf(mine).map((l) => l.text)).toEqual(expect.arrayContaining(['A quiet shooter in a mall of mirrors.', 'The hero is a cat with one eye.']))
    expect(strayEdits(mine)).toEqual([])
    const next = moveOn(mine, 'A shooter in an old mill.', ask('A shooter in an old mill.'))
    expect(linesOf(next).map((l) => l.text).join()).not.toMatch(/mirrors|one eye/)
    expect(strayEdits(next).map((s) => [s.side, s.text])).toEqual([['game', 'A quiet shooter in a mall of mirrors.'], ['must', 'The hero is a cat with one eye.']])
  })
  test('a line that must be in and one that must never be in: the page says so', () => {
    const line = (side: 'must' | 'never' | 'game', text: string) => ({ key: text, side, text, step: 'core' as const })
    expect(alsoWanted(line('never', 'Cats.'), [line('must', 'A cat that warns the player.')])).toBe('cats')
    expect(alsoWanted(line('never', 'Cats.'), [line('must', 'A catapult.')])).toBeNull()
    expect(alsoWanted(line('never', 'Jumpscares in the first minute.'), [line('game', 'The first minute is calm.')])).toBeNull()
  })
})

describe('somebody who wants what cannot be had', () => {
  const BAD = 'Pokemon casino where Pikachu runs slot machines and players bet SOL, winners get paid real money, voice chat with friends, and 20% of the fees go to my wallet'
  const t = through(talk(BAD, 'runner'))
  test('hears about every wish, and nothing of it is promised', () => {
    expect(notesOf(t).map((n) => n.id).toSorted()).toEqual(['brands', 'chat', 'entry', 'luck', 'othermoney', 'self', 'together'])
    const b = briefOf(t)
    expect(b.game).toBe('A card game. Casino.')
    expect(JSON.stringify([b.game, b.must, b.never])).not.toMatch(/pok[eé]mon|pikachu|slot|bet|money|chat|friend|wallet|coin/i)
    // The second mention of a name is found as well.
    expect(sayAgain('A pokemon game. The pokemon is in a codebase')).toBe('Somebody is in a codebase.')
  })
  test('voice chat is not there, and is never taken for the chat to write in, which is', () => {
    const said = (prompt: string) => notesOf(moveOn(null, prompt, ask(prompt))).map((n) => n.id).filter((id) => id === 'chat' || id === 'write')
    for (const s of ['A shooter with voice chat', 'A shooter with voice chat with friends', 'A shooter with proximity voice chat between players', 'A shooter with voice comms', 'A shooter where friends talk to each other by voice']) expect(said(s), s).toEqual(['chat'])
    for (const s of ['A shooter with a text chat', 'A shooter with chat with friends']) expect(said(s), s).not.toContain('chat')
    for (const s of ['A shooter. A voice talks to the player over the radio', 'A shooter without voice chat']) expect(said(s), s).toEqual([])
  })
  test('single lines and answers: names, gambling, and coins the game would pay', () => {
    expect(cannotSay('Pikachu deals the cards')).toMatchObject({ id: 'brands', quote: 'Pikachu' })
    expect(cannotSay('The winner gets 1000 coins')).toMatchObject({ id: 'paying' })
    expect(cannotSay('Every boss pays 5 coins')).toMatchObject({ id: 'paying' })
    for (const fine of ['The player picks up coins', 'A coin rolls down the stairs', 'After each boss the player can open a pack of Pokemon cards', 'You catch cod in the sea', 'The code opens a door']) expect(cannotSay(fine), fine).toBeNull()
    // In a description it is a wish for step 3, and nothing is refused.
    expect(cannotIn('The winner gets 1000 coins')).toEqual([])
  })
  test('what they said about coins reads like a sentence, and is kept for the studio', () => {
    expect(coinsSaid('whoever beats the master gets 500 coins', MOMENTS).rules).toMatchObject([{ when: { on: 'words', text: 'the player beats the master' } }])
    let c = give(talk('shooter'), 'coins', 'Everybody who reaches a goal')
    c = give(c, 'goal', 'A boss is beaten')
    expect(coinLinesOf(c)).toEqual(['Everybody who reaches a goal: a boss is beaten'])
    expect(briefOf(c).coins).toEqual(coinLinesOf(c))
    expect(offersOf(c).offers).toMatchObject([{ kind: 'moment', key: 'boss-beaten' }])
    expect(briefOf(give(talk('shooter'), 'coins', 'Nobody, it is just for fun')).coins).toEqual([])
  })
})

describe('a brief made by hand', () => {
  const must = (id: string, text: string, step = 'core') => ({ id, text, step })
  const base = { game: '', must: [], never: [], not: [], coins: [] }
  test('its ids cannot stand for something else, and the first build does not get everything', () => {
    const b = settleBrief({ ...base, must: ['never-1', 'constructor', 'a', 'b', 'c'].map((id) => must(id, `Line ${id}.`, 'playable')) as never })
    expect(b.must.map((m) => m.id).slice(2)).toEqual(['a', 'b', 'c'])
    expect(b.must[0]!.id).not.toMatch(/^never/)
    expect(b.must[1]!.id).not.toBe('constructor')
    expect(b.must.map((m) => m.step)).toEqual(['playable', 'playable', 'playable', 'core', 'core'])
  })
  test('what cannot be had is named, wherever it was put', () => {
    const b = settleBrief({ ...base, game: 'Real players bet SOL online. 10% of the fees go to me.', must: [must('a', 'Batman drives.'), must('b', 'The winner gets 500 coins.')] as never })
    expect(b.must).toEqual([])
    expect(b.not.map((n) => n.id)).toEqual(expect.arrayContaining(['brands', 'entry', 'self']))
    expect(b.coins).toEqual(['The winner gets 500 coins.'])
  })
  test('one line that does not fit does not cost the others, and no launch', () => {
    const raw = { game: 'x'.repeat(2000), must: [must('ok', 'The lamps flicker.'), must('__proto__', 'Bad id.'), must('a', 'Wrong step.', 'upkeep'), 7, ...Array.from({ length: 20 }, (_, i) => must(`m${i}`, `Line ${i}.`))], never: ['Blood.', 5, 'y'.repeat(500)], economy: { rules: [1] } }
    const b = fittingBrief(raw)!
    expect(b.must.map((m) => m.text).slice(0, 2)).toEqual(['The lamps flicker.', 'Line 0.'])
    expect(b).toMatchObject({ never: ['Blood.'], not: [], coins: [] })
    expect([b.must.length, b.game.length]).toEqual([12, 900])
    expect(Object.keys(b)).not.toContain('economy')
    expect(draftSchema.shape.brief.parse(raw)).toEqual(b)
    for (const x of [null, 'text', 5, [], { game: 5 }]) expect(draftSchema.shape.brief.parse(x)).toBeUndefined()
  })
})

test('single wishes: bullets, headings and what belongs together', () => {
  expect(wishesIn('Rules:\n- No fog, only rain\n* You drive a van with a dent, a bell and a horn\n2) It rains')).toEqual(['No fog', 'only rain', 'You drive a van with a dent, a bell and a horn', 'It rains'])
  expect(linesIn('A shooter without any blood. A tower without end. You win without falling.').never).toEqual(['Blood.'])
  expect(linesIn('sin sangre por favor. ohne waffen bitte').never).toEqual(['Sangre.', 'Waffen.'])
})
