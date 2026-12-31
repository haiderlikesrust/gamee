import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import type { TemplateId } from '../src/lib/types'
import { sandbox } from './builder-helpers'

// Our own ideas and twists: each of them has to become the game it was written for, in every combination.
// Every pair of a hero, a place and a twist is always tried. STAGE_ALL=1 tries all 20,736 ideas, which takes minutes.

const HOME = process.cwd()
const root = sandbox({ AI_MODE: 'demo', PLOOT_TEST_GAMES: 'hunt' })
rmSync(path.join(root, 'games/templates'), { recursive: true, force: true })
cpSync(path.join(HOME, 'games/templates'), path.join(root, 'games/templates'), { recursive: true })
// Nothing is played here, so empty files are enough for the two other looks.
for (const d of ['public/engine/v1', 'engine-test/v1']) { mkdirSync(path.join(root, d), { recursive: true }); for (const f of ['engine.js', 'engine-real.js', 'engine-blocky.js']) writeFileSync(path.join(root, d, f), '') }
const { templateFromWords, templateManifest, planFor } = await import('../src/lib/server/ai/plan')
const { mixInWords } = await import('../src/lib/server/ai/mix-read')
const { templatesOnDisk } = await import('../src/lib/server/ai/templates')
const { cannotIn } = await import('../src/lib/server/ai/ask/can')
const { franchisesIn } = await import('../src/lib/server/ai/flavor')
const { GAMES, ideaFor, sentenceOf, turnsOf, twistsFor, withTwist, withoutTwist } = await import('../src/lib/stage-ideas')
const { lookOf } = await import('../src/lib/stage-words')

const ALL = Object.entries(GAMES) as [TemplateId, NonNullable<(typeof GAMES)[TemplateId]>][]
const big = (s: string) => s.charAt(0).toUpperCase() + s.slice(1), placeName = (l: string) => big(l.split('|')[1]!)
/** What is wrong with a description that should become this game. Empty when nothing is. */
function wrong(text: string, id: TemplateId): string[] {
  const plan = templateFromWords(text), mix = mixInWords(text, templatesOnDisk())
  return [
    ...(plan.template === id ? [] : [`becomes ${plan.template}`]), ...(plan.clear ? [] : ['not clear']), ...(mix ? [`mixes ${mix.main} and ${mix.second}`] : []),
    ...cannotIn(text, false, templateManifest(id).look).map((f) => `cannot ${f.id}: ${f.quote}`), ...franchisesIn(text).map((f) => `name ${f}`),
  ]
}
const LINES = ALL.flatMap(([, g]) => [...g.heroes, ...g.places.map((l) => l.split('|')[1]!), ...g.twists])

describe('the lists', () => {
  test('twelve of each for every game, and no line twice', () => {
    expect(ALL.map(([id]) => id).toSorted()).toEqual(templatesOnDisk().toSorted())
    for (const [id, g] of ALL) expect([id, g.heroes.length, g.places.length, g.twists.length]).toEqual([id, 12, 12, 12])
    // A held part tells which game it belongs to.
    expect(new Set(LINES.map((l) => l.toLowerCase())).size).toBe(LINES.length)
  })
  test('plain lines: a hero goes behind "You are", nothing has a dash, a dot or an exclamation mark', () => {
    for (const [, g] of ALL) for (const h of g.heroes) expect(h).toMatch(/^(?:a [^aeiou]|a (?:uni|one)|an [aeiou]|two )/)
    for (const l of LINES) { expect(l).not.toMatch(/[-–—.!?;:]/); expect(l.length).toBeLessThanOrEqual(62) }
  })
})

describe.each(ALL)('%s', (id, g) => {
  test('every idea becomes this game', () => {
    const bad: string[] = []
    for (let h = 0; h < 12; h++) for (let p = 0; p < 12; p++) for (const t of process.env.STAGE_ALL ? Array.from({ length: 12 }, (_, i) => i) : [(h * 5 + p) % 12]) {
      const text = sentenceOf({ hero: big(g.heroes[h]!), place: placeName(g.places[p]!), twist: g.twists[t]! }, id), why = wrong(text, id)
      if (why.length) bad.push(`${why.join(', ')} <- ${text}`)
    }
    expect(bad).toEqual([])
  }, 900_000)
  test('a twist changes nothing else, alone and with all the others', () => {
    const base = ideaFor('a coin', {}, id).text, all = turnsOf(id)
    const bad = [...all.map((t) => withTwist(base, t.sentence)), all.reduce((s, t) => withTwist(s, t.sentence), base)].flatMap((text) => { const why = wrong(text, id); return why.length ? [`${why.join(', ')} <- ${text}`] : [] })
    expect(bad).toEqual([])
  }, 60_000)
  test('eight to twelve twists, each of them gone once it is in the text', () => {
    const list = twistsFor(id, 'A game')
    expect(list.length).toBeGreaterThanOrEqual(8); expect(list.length).toBeLessThanOrEqual(12)
    const all = turnsOf(id)
    for (const key of ['id', 'label', 'sentence'] as const) expect(new Set(all.map((t) => t[key])).size).toBe(all.length)
    for (const t of all) {
      expect([t.id, t.said.test(t.sentence)]).toEqual([t.id, true])
      expect(twistsFor(id, `A game. ${t.sentence}`).map((x) => x.id)).not.toContain(t.id)
      expect(t.sentence).toMatch(/^[A-Z][^-–—!?;:]*\.$/); expect(t.label.length).toBeLessThanOrEqual(26)
    }
  })
  test('the server plans it, without a question which game', async () => {
    const plan = await planFor(ideaFor('Midnight Noodle', {}, id).text, { mayUseModel: false })
    expect(plan).toMatchObject({ template: id, fit: 'good' })
    expect(plan).not.toHaveProperty('mix')
  })
})

describe('an idea', () => {
  test('the same name gives the same first idea, however it is written', () => {
    expect(ideaFor('Midnight Noodle')).toEqual(ideaFor(' midnight  noodle 0'))
    const games = new Set(Array.from({ length: 200 }, (_, i) => ideaFor(`Coin of ${String.fromCharCode(97 + (i % 26))}${i}x`).text.split(' ').slice(0, 4).join(' ')))
    expect(games.size).toBeGreaterThan(12)
  })
  test('again: everything that is not held changes, and all twelve come before one comes twice', () => {
    for (const name of ['Midnight Noodle', 'DOGE', '月', '', 'Coin 420']) for (const id of ['racer', 'cards'] as const) {
      const seen = Array.from({ length: 12 }, (_, n) => ideaFor(`${name} ${n}`, {}, id))
      for (const part of ['hero', 'place', 'twist'] as const) expect(new Set(seen.map((i) => i[part])).size).toBe(12)
    }
  })
  test('what is held stays, and so does its game', () => {
    const first = ideaFor('Midnight Noodle 0')
    for (const part of ['hero', 'place', 'twist'] as const) for (let n = 1; n < 6; n++) {
      const next = ideaFor(`Midnight Noodle ${n}`, { [part]: first[part] })
      expect(next[part]).toBe(first[part])
      for (const other of (['hero', 'place', 'twist'] as const).filter((x) => x !== part)) expect(next[other]).not.toBe(first[other])
      expect(templateFromWords(next.text).template).toBe(templateFromWords(first.text).template)
    }
    expect(ideaFor('x 5', first)).toEqual(first)
  })
  test('reads like this', () => {
    expect(ideaFor('x', { hero: 'A cat with a noodle cart', place: 'A snowy mountain road at night', twist: 'The road gets narrower every lap' }).text).toBe('You are a cat with a noodle cart. Race karts down a snowy mountain road at night. The road gets narrower every lap.')
  })
})

describe('a twist', () => {
  const ids = (id: TemplateId, text: string) => twistsFor(id, text).map((t) => t.id)
  test('never what the text has already, in whatever words', () => {
    expect(ids('racer', 'a race at midnight in the snow where police chase you')).not.toEqual(expect.arrayContaining(['night']))
    for (const no of ['night', 'snow', 'fog', 'rain', 'chase']) expect(ids('racer', 'a race at midnight in the snow where police chase you')).not.toContain(no)
    expect(ids('fps', 'you only get one life and fight a boss')).not.toEqual(expect.arrayContaining(['life']))
    expect(ids('dash', 'an endless run')).not.toContain('night') // it is night there anyway
    for (const id of ['cards', 'puzzle'] as const) for (const sky of ['snow', 'rain', 'fog', 'night']) expect(ids(id, 'a game')).not.toContain(sky)
  })
  test('one about the sky changes the look', () => {
    for (const [id, sentence, want] of [['racer', 'It is night.', 'night clear'], ['racer', 'It is snowing.', 'dusk snow'], ['runner', 'There is thick fog.', 'day fog'], ['blocks', 'It is raining.', 'day rain']] as const) {
      const { look } = lookOf(withTwist('A game', sentence), id)
      expect(`${look.time} ${look.weather}`).toBe(want)
    }
  })
  test('one tap adds the sentence, the second takes exactly that one out', () => {
    for (const text of ['Karts race down a hill.', 'Karts race!\n\nAnd more…', 'It is night. Karts race.']) {
      const one = withTwist(text, 'It is snowing.'), two = withTwist(one, 'One crash and the race is over.')
      expect(one).toBe(`${text} It is snowing.`)
      expect(withoutTwist(one, 'It is snowing.')).toBe(text)
      expect(withoutTwist(two, 'It is snowing.')).toBe(`${text} One crash and the race is over.`)
    }
    expect(withTwist('karts race', 'It is night.')).toBe('karts race. It is night.')
    expect([withTwist('', 'It is night.'), withoutTwist('It is night.', 'It is night.'), withoutTwist('It is night. Karts.', 'It is night.')]).toEqual(['It is night.', '', 'Karts.'])
    expect(withoutTwist('It was night.', 'It is night.')).toBe('It was night.')
  })
})
