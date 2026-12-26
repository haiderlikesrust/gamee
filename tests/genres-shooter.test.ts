import { expect, test } from 'vitest'
import { sandbox } from './builder-helpers'

sandbox({ AI_MODE: 'demo' })
const { templateFromWords } = await import('../src/lib/server/ai/plan')

// What people write when they want the shooter, and what sounds like it and is another game.

const SHOOTER = [
  'make a game like call of duty with my coin',
  'special forces clear a house room by room at night',
  'realistic war shooter, snipers in the windows, hold the street',
  'you play a soldier, take the village street by street and then hold out until the helicopter comes',
  'swat team storms a bank, hostages inside',
  'zombies in a city, i have a shotgun and a rifle, headshots give more',
  'stealth mission, sneak past the guards with a silenced pistol',
  'cs go style bomb defuse but with frogs',
  'cowboy shootout in a dusty town',
  'sniper on a roof, one shot one kill',
  'my guy has an ak 47 and fights a cartel boss',
  'ww2 trench battle, first person',
  'a military game with really good graphics',
  'gangsters vs cops, big gun fight in the streets',
  'war game where u storm buildings and throw grenades',
  // Spanish
  'un juego de guerra realista con soldados en la ciudad', 'un shooter en primera persona contra narcos', 'un francotirador en un tejado', 'juego tipo call of duty con mi moneda', 'policias contra ladrones a tiros',
  // French
  'un jeu de guerre à la première personne', 'des soldats prennent une ville rue par rue', 'un tireur d’élite sur un toit', 'fps réaliste avec des fusils',
  // German
  'ein Kriegsspiel mit echten Waffen', 'Soldaten stürmen ein Haus, Raum für Raum', 'ein Ballerspiel aus der Ich-Perspektive', 'Scharfschütze auf dem Dach',
  // Portuguese
  'jogo de tiro realista estilo call of duty', 'um atirador de elite num prédio', 'jogo de guerra com soldados e fuzis',
  // Italian
  'uno sparatutto in prima persona ambientato in guerra', 'soldati in una città distrutta, armi vere', 'un cecchino sul tetto',
  // Russian
  'шутер от первого лица про спецназ', 'игра про войну, солдаты штурмуют город', 'снайпер на крыше',
  // Turkish, Polish
  'gerçekçi savaş oyunu, askerler ve silahlar', 'birinci şahıs nişancı oyunu', 'strzelanka wojenna z żołnierzami', 'gra wojenna, snajper na dachu',
  // Chinese, Japanese, Korean
  '第一人称射击游戏', '写实的战争射击，巷战', 'リアルなFPS、兵士が街で戦う', '銃撃戦のゲーム', '1인칭 슈팅 게임', '현실적인 총게임, 군인',
  // Arabic, Indonesian, Vietnamese
  'لعبة حرب واقعية مع جنود', 'لعبة إطلاق نار من منظور الشخص الأول', 'game perang tembak tembakan', 'game bắn súng góc nhìn thứ nhất', 'lính bắn tỉa trên mái nhà',
]

/** The kind each of these should be, or nothing when only the shooter would be wrong. */
const OTHERS: [other: string, prompt: string][] = [
  ['tanks', 'tank battle in a ruined city'], ['football', 'shoot hoops with my dog'], ['tactics', 'turn based soldiers on tiles, cover gives a bonus'],
  ['royale', '100 players drop on an island with guns, last one standing wins'], ['towers', 'i place gun turrets along the road and they shoot the goblins'],
  ['skies', 'space ship dogfight with lasers'], ['survivors', 'my wizard shoots by himself, thousands of bats, i pick upgrades'], ['slasher', 'fight with swords, no guns allowed'],
  ['horror', 'hide from a killer in an empty school, you have no weapon'], ['cards', 'a card game about world war 2, each card is a soldier'], ['puzzle', 'bubble shooter with my logo on the bubbles'],
  ['city', 'like gta, drive around the city and steal cars'], ['golf', 'golf shots around a park with ramps'], ['', 'a photo safari, shoot pictures of lions'], ['', 'penalty shootout against a giant goalkeeper'],
  ['cards', 'un juego de cartas de guerra'], ['tanks', 'mit dem Panzer fahren und schiessen'], ['', 'tirs au but contre un gardien géant'], ['blocks', 'build a house out of blocks before the zombies come at night'],
  ['farm', 'a farm for retired soldiers, they grow tomatoes'],
]

test('what people write for the shooter gets the shooter', () => {
  const picks = SHOOTER.map((prompt) => ({ prompt, ...templateFromWords(prompt) }))
  expect(picks.filter((p) => p.template !== 'fps').map((p) => `${p.prompt} (got ${p.template})`)).toEqual([])
  // Every open one costs a question to a model.
  expect(picks.filter((p) => !p.clear).length, picks.filter((p) => !p.clear).map((p) => p.prompt).join('\n')).toBeLessThanOrEqual(3)
})
test('what only sounds like it does not', () => {
  const wrong = OTHERS.map(([other, prompt]) => ({ other, prompt, ...templateFromWords(prompt) })).filter((p) => (p.other ? p.template !== p.other : p.clear && p.template === 'fps'))
  expect(wrong.map((p) => `${p.prompt} (got ${p.template}${p.clear ? '' : '?'}, wanted ${p.other || 'no shooter'})`)).toEqual([])
})
