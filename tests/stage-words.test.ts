import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { settingFor } from '../src/lib/server/ai/flavor'
import { asNoun, lookOf, marks, worldOf } from '../src/lib/stage-words'
import type { TemplateId } from '../src/lib/types'

// Which words of a description change the stage of the create page, and what is said about those that cannot.

const GAMES: TemplateId[] = ['fps', 'slasher', 'racer', 'motorsport', 'runner', 'royale', 'dash', 'towers', 'blocks', 'football', 'carball', 'puzzle', 'cards']
const lit = (text: string, template: TemplateId = 'racer') => marks(text, template).map((m) => `${m.kind}:${text.slice(m.from, m.to)}`)
const sky = (text: string, template: TemplateId = 'racer') => { const { look } = lookOf(text, template); return `${look.time} ${look.weather}` }
/** Only what light and sky do. */
const air = (text: string, template: TemplateId = 'racer') => lit(text, template).filter((m) => !m.startsWith('game:'))

describe('the look', () => {
  test('nothing said: every game keeps the light and the sky of its manifest', () => {
    for (const id of GAMES) {
      const m = JSON.parse(readFileSync(path.join(process.cwd(), 'games/templates', id, 'manifest.json'), 'utf8')) as { theme: { time: string; weather: string } }
      const time = m.theme.time === 'dawn' ? 'dusk' : m.theme.time, weather = m.theme.weather === 'embers' ? 'clear' : m.theme.weather
      expect([id, sky('', id), sky('A game', id)]).toEqual([id, `${time} ${weather}`, `${time} ${weather}`])
    }
  })
  test('the sentence of the design', () => {
    const text = 'A pink noodle cart races down a snowy mountain road at night. Do not spill the soup.'
    expect(lit(text)).toEqual(['game:cart', 'game:races', 'weather:snowy', 'game:road', 'time:night'])
    expect(lookOf(text, 'racer')).toEqual({ look: { template: 'racer', time: 'night', weather: 'snow', tint: 'pink' }, missing: ['pink'] })
  })
  test.each([
    ['a race at sunset in the fog', 'dusk fog'], ['a sunny race', 'day clear'], ['racing thru the rain at nite', 'night rain'], ['kart race, its snowing', 'dusk snow'],
    ['race on a frozen lake at noon', 'day snow'], ['a race through a haunted town', 'night fog'], ['a race in a cyberpunk city', 'night rain'], ['a sunny race through the city', 'day clear'],
    ['race karts at night', 'night clear'], ['a race on mars', 'night clear'], ['NIGHT RACE IN THE RAIN', 'night rain'], ['a race in a snowstorm', 'dusk snow'], ['a midnight race', 'night clear'], ['Night Race', 'night clear'], ['Neon Night Drift', 'night rain'], ['race after nightfall', 'night clear'], ['race home before nightfall', 'dusk clear'], ['the sun is shining on the race', 'day clear'],
  ])('%s', (text, want) => { expect(sky(text)).toBe(want) })
  test('games over a table have no sky, and say so', () => {
    expect(lookOf('match three at night in the snow', 'puzzle')).toEqual({ look: { template: 'puzzle', time: 'night', weather: 'clear' }, missing: ['snow'] })
    expect(air('match three at night in the snow', 'puzzle')).toEqual([])
    expect(air('a card duel at sunset in the rain', 'cards')).toEqual(['time:sunset'])
    expect(lookOf('a card duel at sunset in the rain', 'cards').missing).toEqual(['rain'])
  })
  test('a battle royale is no war in the fog, and its storm is no weather', () => {
    expect(sky('a battle royale where the storm closes in', 'royale')).toBe('day clear')
    expect(sky('a battle royale in a thunderstorm', 'royale')).toBe('day rain')
  })
})

describe('what is not wanted', () => {
  test.each([
    'a race, not at night', 'a race but no snow', 'a race without rain', 'no snow, rain or fog, just a race', 'race karts, never dark', 'a race that is not in the snow', 'a race. No rain. No fog.', 'a race, it doesn’t rain', "a race that isn't at night",
    'a snow free race', 'a race with no fog and no rain', 'not night, not snow, only a race', 'a race, please dont make it dark', 'never race in the rain', 'a race where it is not even dark', 'it should not be at night and there should be no rain',
  ])('%s', (text) => { expect([sky(text), air(text)]).toEqual(['dusk clear', []]) })
  test('only what is meant by it', () => {
    expect(sky('not in the snow but at night')).toBe('night clear')
    expect(sky('no snow, night race')).toBe('night clear')
    expect(sky('a race not only at night')).toBe('night clear')
    expect(sky('No fog. A snowy race at night.')).toBe('night snow')
    expect(lit('a race with no cars', 'racer')).toEqual(['game:race'])
  })
})

describe('words that mean something else', () => {
  test.each(['Midnight Cats race for fun', 'Kart race with the Midnight Cats', 'a race called midnight', 'a race for $NIGHT', 'a race named "Snow at Night"', 'a race against Snow White', 'an ice cream truck race', 'karts race and it rains money', 'a race in the fog of war', 'racers storm the castle', 'karts with dark humour'])('%s', (text) => {
    expect([sky(text), air(text)]).toEqual(['dusk clear', []])
  })
  test('beside a name the same word counts', () => { expect(sky('Midnight Cats is a race at night')).toBe('night clear') })
  test('somebody who writes every word like a name', () => { expect(sky('A Kart Race Down A Snowy Road At Night')).toBe('night snow') })
  test('colours', () => {
    expect(lookOf('push an orange, then race', 'racer').look).not.toHaveProperty('tint')
    expect(lookOf('a race on the black market', 'racer').missing).toEqual([])
    expect(lookOf('a red car', 'racer')).toMatchObject({ look: { tint: 'red' }, missing: ['red'] })
    expect(lookOf('a race with no red cars', 'racer').missing).toEqual([])
  })
})

describe('said honestly', () => {
  test.each<[string, TemplateId, string[]]>([
    ['a dragon races two robots', 'racer', ['a dragon', 'robots']], ['race on the big moon with a yellow cat', 'racer', ['the moon', 'yellow', 'a cat']], ['a race from sunset into the night', 'racer', ['night']], ['a race with a day and night cycle', 'racer', ['day and night']],
    ['swords against giants', 'slasher', []], ['swords against dragons', 'slasher', ['dragons']], ['dig in a forest', 'blocks', []], ['a race with no dragons', 'racer', []], ['a race through a ghost town', 'racer', []],
    ['a race with cats, dogs, cows, frogs and bees', 'racer', ['cats', 'dogs', 'cows', 'frogs']],
  ])('%s', (text, id, missing) => { expect(lookOf(text, id).missing).toEqual(missing) })
  test('every word that lights up belongs to the look, never to the other one', () => {
    expect(air('It starts at sunset and ends at night, then night again')).toEqual(['time:night', 'time:night'])
    expect(lookOf('It starts at sunset and ends at night, then night again', 'racer').missing).toEqual(['sunset'])
  })
  test('only the words of the game on the stage', () => {
    const text = 'Karts race and shoot each other'
    expect([lit(text, 'racer'), lit(text, 'fps'), lit(text, 'cards')]).toEqual([['game:Karts', 'game:race'], ['game:shoot'], []])
    expect(marks(text).map((m) => m.kind)).toEqual(['game', 'game'])
  })
})

describe('any text', () => {
  test.each(['Ein Rennen im Winter durch die Stadt', 'una carrera de noche en la nieve con un robot', 'une course de nuit dans la ville sous la pluie avec des robots', 'uma corrida no gelo com um robot', '夜のレース', 'гонки ночью в снегу', 'سباق في الليل', 'een race in de winter met een auto', ''])('other languages light nothing up: %s', (text) => {
    expect([marks(text, 'racer'), lookOf(text, 'racer').missing, sky(text)]).toEqual([[], [], 'dusk clear'])
  })
  test('places are those of the text as it was typed', () => {
    const text = '🏎️🏎️ İ’m  racing\n\tat   NIGHT — in the snow!!'
    expect(lit(text)).toEqual(['game:racing', 'time:NIGHT', 'weather:snow'])
  })
  test('in order, none over another, never a colour', () => {
    const text = 'Endless run over rooftops at midnight in a red thunderstorm, card duels on trains in the snowy night, neon robots, last one standing shooters with swords. '.repeat(3)
    for (const id of [...GAMES, undefined]) {
      const all = marks(text, id)
      for (const [i, m] of all.entries()) { expect(m.to).toBeGreaterThan(m.from); if (i) expect(m.from).toBeGreaterThanOrEqual(all[i - 1]!.to); expect(m.kind).not.toBe('colour') }
    }
  })
  test('a very long text is read while somebody types', () => {
    const text = 'No snow, rain or fog, but a kart race at night through the Dark Forest of Big Cats, called Moon Run. '.repeat(100)
    marks(text, 'racer')
    const from = performance.now()
    marks(text, 'racer'); lookOf(text, 'racer')
    expect(performance.now() - from).toBeLessThan(400)
    expect(sky(text)).toBe('night clear')
  })
})

test('the world is the one from which a coin starts', () => {
  const words = ['ice', 'frosty', 'viking', 'lava', 'volcano', 'demons', 'neon', 'cyberpunk', 'robots', 'city', 'space', 'planets', 'moon', 'aliens', 'jungle', 'forest', 'garden', 'monkey', 'desert', 'cowboys', 'canyon', 'pirates', 'islands', 'beach', 'water', 'zombies', 'haunted', 'ghosts', 'skeletons', 'candy', 'cats', 'ducks', 'toys', 'cake', 'soldiers', 'army', 'tanks', 'chairs', 'a tower that breathes fire', 'fire at the walls']
  const texts = words.flatMap((a, i) => [`a game with ${a}`, `${a} and ${words[(i * 7 + 3) % words.length]}`, `a game with ${a}, ${words[(i * 11 + 5) % words.length]} and ${words[(i * 13 + 8) % words.length]}`, `no ${a} but ${words[(i * 5 + 1) % words.length]}`])
  for (const text of texts) expect([text, worldOf(text)]).toEqual([text, settingFor(text).id])
})

test('what is not in the preview is named as a thing', () => {
  expect(['rains', 'Snowy', 'foggy', 'by day', 'sunny', 'dark', 'storm', 'night'].map(asNoun)).toEqual(['rain', 'snow', 'fog', 'daylight', 'sunshine', 'darkness', 'storm', 'night'])
})

test('Rocket League is a game and no rocket, and a match that burns is no match three', () => {
  expect(lookOf('rocket league in the rain', 'carball').missing).toEqual([])
  expect(lit('A match three game. Ice only melts next to a match.', 'puzzle')).toEqual(['game:match three'])
  expect(lit('Match the gems', 'puzzle')).toEqual(['game:Match', 'game:gems'])
})
