import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { blankEconomy } from '../src/lib/rules'
import { manifestSchema, type Rule } from '../src/lib/types'
import { askFromWords } from '../src/lib/server/ai/ask'
import { withLocks } from '../src/lib/server/ai/ask/locks'
import { readRule } from '../src/lib/server/ai/read'
import { checkClaims } from '../src/lib/server/ai/read/claims'
import { readPrompt } from '../src/lib/server/ai/read/prompt'
import { OLD_SHOOTER } from './old-shooter'

// The shooter has positions, houses, counter attacks and a captain, where the first one had waves, drones and barrels.
// What a creator says about the new ones becomes a rule, and what they say about the old ones stays in their words
// for the AI to build. Neither is dropped without a word, and neither becomes another moment that is easier to do.

const shooter = manifestSchema.parse(JSON.parse(readFileSync('games/templates/fps/manifest.json', 'utf8'))), { moments, without } = shooter
const whenOf = ({ when: w }: Rule) => (w.on === 'moment' ? `${w.key}${w.nth > 1 ? `*${w.nth}` : ''}` : w.on === 'words' ? `“${w.text}”` : w.on)
const line = (r: Rule) => `${whenOf(r)} > ${r.then.map((t) => (t.do === 'coins' ? t.coins : t.do)).join('+')} ${r.limit.times}/${r.limit.per}`
const found = (text: string) => { const { said, open } = readPrompt(text, moments, without); return [...said.map((s) => line(s.rule)), ...open.map((o) => `${o.moment.key} > ?`)] }
const oneLine = (text: string) => { const r = readRule(text, { symbol: 'MOSS', economy: blankEconomy(), moments }); return r.rule && line(r.rule) }
const made = { look: shooter.look, without }
/** Everything the page says about coins that is no rule. */
const told = (text: string) => withLocks(askFromWords(text, { template: 'fps', close: true }, moments, made), text, { made }).loose.map((l) => [l.words, l.coins])

const ASKED: [string, string][] = [
  ['every headshot pays 5 coins', 'headshot > 5 5/day'],
  ['beat the captain and get 200 coins', 'boss-beaten > 200 1/day'],
  ['10 coins for each position you capture', 'position-taken > 10 5/day'],
  ['50 coins for a kill streak of 4', 'chain-four > 50 1/day'],
  ['finish the operation, win 500', 'won > 500 1/day'],
]

describe('what this shooter can pay for', () => {
  test.each(ASKED)('%s', (text, want) => {
    expect(found(text)).toEqual([want])
    expect(oneLine(text)).toBe(want)
    expect(told(text)).toEqual([])
  })
  test('all of it in one description', () => {
    const together = `A shooter in a harbour at night. ${ASKED.map(([t]) => t).join(', ')}`
    expect(found(together)).toEqual(ASKED.map(([, want]) => want))
    expect(told(together)).toEqual([])
    expect(found(ASKED.map(([t]) => `${t}.`).join(' '))).toEqual(ASKED.map(([, want]) => want))
  })
  test('the brief names each of them with what it is for, and what the AI has to build as well', () => {
    const text = `A shooter in a harbour at night. ${ASKED.map(([t]) => t).join(', ')}. every wave you clear pays 20 coins`
    expect(askFromWords(text, { template: 'fps', close: true }, moments, made).coins).toEqual([...ASKED.map(([t]) => t), 'every wave you clear pays 20 coins'])
    // "every" in the next sentence says nothing about this one.
    expect(found(text).slice(4)).toEqual(['won > 500 1/day', '“every wave you clear” > 20 5/day'])
    // A word that no rule was made of is never lost for it.
    expect(askFromWords('A shooter. if you beat the captain, you get 500 coins and a badge', { template: 'fps', close: true }, moments, made).coins).toEqual(['you get 500 coins and a badge'])
  })
  test.each<[string, string]>([
    ['10 coins per position', 'position-taken > 10 5/day'],
    ['30 coins for each house you clear', 'house-cleared > 30 5/day'],
    ['survive the counter attack, 80 coins', 'counter-beaten > 80 1/day'],
    ['hold the position against the counter attack and get 80 coins', 'counter-beaten > 80 1/day'],
    ['every mission pays 100 coins', 'mission-cleared > 100 5/day'],
    ['whoever wins the mission gets 2000 coins', 'mission-cleared > 2000 1/day'],
    ['the last mission pays 900 coins', 'won > 900 1/day'],
    ['whoever finishes the whole operation gets 500 coins', 'won > 500 1/day'],
    ['each win 500 coin', 'won > 500 5/day'],
    ['knife kills pay 8 coins', 'melee-kill > 8 5/day'],
    ['8 coins for every grenade kill', 'grenade-hit > 8 5/day'],
    ['3 grenade kills pay 40 coins', 'grenade-hit*3 > 40 1/day'],
    ['2 coins for each guard you take out', 'enemy-beaten > 2 5/day'],
    ['a 4 kill streak pays 50 coins', 'chain-four > 50 1/day'],
    ['get 3 killstreaks and earn 50 coins', 'chain-four*3 > 50 1/day'],
    ['players earn coins for headshots', 'headshot > ?'],
  ])('%s', (text, want) => expect(found(text)).toEqual([want]))
})

describe('a bare number', () => {
  test('one that is won is coins, whatever it is won for', () => {
    expect(found('beat the boss, win 500')).toEqual(['boss-beaten > 500 1/day'])
    expect(found('capture a position, win 50')).toEqual(['position-taken > 50 1/day'])
  })
  test('one that is only got could be points as well, so it is said back', () => {
    for (const text of ['beat the boss, get 500', 'headshots pay 5']) expect([found(text), told(text)], text).toEqual([[], [[text, Number(/\d+/.exec(text)![0])]]])
  })
  test('a number of something else is none', () => {
    for (const text of ['finish the operation, win 500 points', 'finish the operation, win 500 gold', 'finish the operation and win 3 stars']) expect(readPrompt(text, moments, without).said.filter((s) => s.rule.then.some((t) => t.do === 'coins')), text).toEqual([])
  })
})

describe('what is harder than a moment of the game stays in their words', () => {
  test.each<[string, string[]]>([
    ['killstreak of 10 = 100 coins', ['“killstreak of 10” > 100 1/day']],
    ['kill 10 enemies without stopping and get 20 coins', ['“you kill 10 enemies without stopping” > 20 1/day']],
    ['kill 3 enemies with one grenade and get 30 coins', ['“you kill 3 enemies with one grenade” > 30 1/day']],
    ['20 coins if u shoot down a drone, but only once an hour', ['“you shoot down a drone” > 20 1/hour']],
    ['20 coins if you shoot a melon', ['“you shoot a melon” > 20 1/day']],
    ['the captain pays 30 coins to whoever brings him the flag', ['“the player brings him the flag” > 30 1/day']],
  ])('%s', (text, want) => expect(found(text)).toEqual(want))
})

describe('the waves of the first shooter', () => {
  const gone = OLD_SHOOTER.filter((m) => !moments.some((n) => n.key === m.key))
  test('nothing about them is offered here', () => {
    expect(gone.map((m) => m.key)).toContain('wave-cleared')
    const words = JSON.stringify(moments)
    for (const word of ['wave', 'drone', 'barrel', 'medkit', 'health pack', 'scratch']) expect(words.toLowerCase(), word).not.toContain(word)
    // Not even to a small model that insists on the old name.
    const text = 'zombies. every wave you clear pays 50 coins'
    for (const m of gone) expect(JSON.stringify(checkClaims([{ quote: 'every wave you clear pays 50 coins', says_when: 'every wave you clear', on: 'moment', key: m.key, number: 1, coins: 50 }], text, moments).said), m.key).not.toContain(m.key)
  })
  test.each<[string, string[]]>([
    ['every wave pays 50 coins', ['“every wave” > 50 5/day']],
    ['every wave u clear pays 50 coins', ['“every wave you clear” > 50 5/day']],
    ['clear a wave and get 50 coins', ['“you clear a wave” > 50 1/day']],
    ['35 coins every wave that u hold', ['“every wave that you hold” > 35 5/day']],
    ['a western shooter, ticker is $DUST every wave u clear pays 50 $DUST', ['“every wave you clear” > 50 5/day']],
    ['whoever clears a wave without getting hit earns 250 coins', ['“the player clears a wave without getting hit” > 250 1/day']],
    ['grab a medkit = 1 coin', ['“you grab a medkit” > 1 1/day']],
  ])('built by the AI: %s', (text, want) => expect([found(text), told(text)]).toEqual([want, []]))
  test.each<[string, string[], number[]]>([
    ['2 coins per kill, 5 per headshot, 40 per wave, 700 for the boss', ['enemy-beaten > 2 5/day', 'headshot > 5 5/day', 'boss-beaten > 700 1/day'], [40]],
    ['coins: 5 per kill, 50 per wave, 1000 per boss', ['enemy-beaten > 5 5/day', 'boss-beaten > 1000 5/day'], [50]],
    ['payouts in coins: wave 50, boss 1000', ['boss-beaten > 1000 1/day'], [50]],
    ['boss=1k, wave=50, headshot=5 (coins)', ['boss-beaten > 1000 1/day', 'headshot > 5 1/day'], [50]],
    ['the boss gives 300 coins but only once a week, every wave = 4 coins', ['boss-beaten > 300 1/ever'], [4]],
    ['reward: 60 coins / wave', [], [60]],
    ['blow up barrels to kill enemies, each time that works u get 6 coins', [], [6]],
  ])('said back with its number, next to what became a rule: %s', (text, rules, back) => {
    expect(found(text)).toEqual(rules)
    expect(told(text).map(([, coins]) => coins)).toEqual(back)
  })
  test('a price is still a price', () => {
    for (const text of ['a new gun is 500 coins', 'a gun = 40, a rocket = 90 coins', 'shotgun: 300 coins. medkit: 50 coins. grenade: 25 coins']) expect([found(text), told(text)], text).toEqual([[], []])
  })
})

describe('with one life', () => {
  // The words used to be a price ("one life"), or the boss alone was paid, or paid only for the second one.
  test.each<[string, string[]]>([
    ['beat the boss with one life and get 100 coins', ['“you beat the boss with one life” > 100 1/day']],
    ['beat the captain on one life for 100 coins', ['“you beat the captain on one life” > 100 1/day']],
    ['you get 100 coins if you beat the boss with one life', ['“you beat the boss with one life” > 100 1/day']],
    ['you get 100 coins if you beat the boss with two lives', ['“you beat the boss with two lives” > 100 1/day']],
    ['you get 100 coins if you beat the boss with one pistol', ['“you beat the boss with one pistol” > 100 1/day']],
    ['100 coins if you beat the boss in one go', ['boss-beaten > 100 1/day']],
    ['100 coins for beating 3 bosses', ['boss-beaten*3 > 100 1/day']],
    ['defuse the bomb to earn 150 coins', ['“you defuse the bomb” > 150 1/day']],
    ['beat the captain to earn 150 coins', ['boss-beaten > 150 1/day']],
  ])('%s', (text, want) => expect(found(text)).toEqual(want))
  test.each(['one more life for 100 coins', 'another life costs 100 coins', 'buy one life for 50 coins', 'get one life for 50 coins'])('still a price: %s', (text) => expect(found(text)).toEqual([]))
  test('nobody is given a life for that, and a gift of a life is still one', () => {
    const lives = (text: string) => readPrompt(text, moments).said.flatMap((s) => s.rule.then).filter((t) => t.do === 'life').length
    expect(['you get 100 coins if you beat the boss with one life', 'when you beat the boss with two lives left you get 100 points'].map(lives)).toEqual([0, 0])
    expect(['when the boss is beaten reward the player with one life', 'when you beat the boss you get one life'].map(lives)).toEqual([1, 1])
  })
})
