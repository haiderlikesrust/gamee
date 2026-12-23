import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { readRule } from '@/lib/server/ai/read'
import { rulesInPrompt } from '@/lib/server/ai/read/prompt'
import { blankEconomy } from '@/lib/rules'
import { manifestSchema, type Rule } from '@/lib/types'

const dir = path.join(import.meta.dirname, '../games/templates/blocks')
const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')))
const code = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8')).join('\n')

const YES = [
  'a block world where you mine ore and build a house before night', 'minecraft but with my dog coin', 'dig down for diamonds, craft better tools, survive seven nights', 'survival crafting on an island',
  'let me build whatever i want with blocks', 'chop trees, make a workbench, fight zombies at night', 'a voxel sandbox with caves and lava', 'everything is made of cubes, you can break and place all of them',
  'stranded on an island, gather wood and stone, build a shelter', 'mine coal, iron and gold and light four beacons', 'base building survival with monsters at night', 'peaceful building game, no enemies, just blocks',
  'you crash on a planet and have to craft everything yourself', 'gather food, make fire, survive the winter',
  'eine welt aus blöcken, man kann alles abbauen und bauen', 'holz hacken, werkzeug bauen, nachts kommen monster', 'überleben auf einer insel, hütte bauen',
  'un mundo de bloques donde puedes construir y minar', 'juego de supervivencia, cortar madera y construir una casa', 'cavar minas y fabricar herramientas',
  'um mundo de blocos para construir e minerar', 'sobreviver numa ilha e construir uma casa de madeira',
  'un monde en blocs où on peut tout construire', 'creuser des mines, fabriquer des outils, survivre la nuit', 'jeu de survie, construire une cabane',
  'un mondo di blocchi dove scavare e costruire', "sopravvivenza su un'isola, taglia la legna e costruisci",
  'майнкрафт с моей монетой', 'строить дом из блоков и выживать ночью', 'копать руду и строить базу',
  'bloklardan oluşan bir dünya, kaz ve inşa et', 'hayatta kalma oyunu, ev yap, maden kaz', 'świat z klocków, kopanie i budowanie', 'gra survival, buduj dom i przetrwaj noc',
  'game seperti minecraft, gali dan bangun rumah', 'trò chơi sinh tồn xây nhà bằng khối', '方块世界 挖矿 建造', '我的世界那样的游戏', 'マインクラフトみたいなゲーム', 'ブロックで家を建てるサバイバル', '블록으로 집을 짓고 광물을 캐는 게임', '마인크래프트 같은 게임',
]
/** Blocks, mines and houses that belong to another kind of game. */
const NO = [
  'tetris with blocks that fall', 'a block puzzle where you clear lines', 'break the bricks with a ball and a paddle', 'build a theme park and earn from visitors', 'tower defense, build towers along the road', 'a farm with crops and cows, sell milk',
  'jump from block to block over lava', 'zombies at night in the city, shoot them with a shotgun', '100 players, storm closes in, last one alive', 'match three gems with my frogs', 'locked in an old mine, a monster hunts you, find the way out',
  'mine cart race down a mountain', 'collect cards and build a deck', 'boxing, block the punches and hit back', 'an idle gold mine, hire miners and get rich', 'run a restaurant and craft burgers', 'the bricks are the beat, tap in time to the music',
  'construir torres para defender el camino', 'jeu de blocs qui tombent comme tetris', 'sobrevivir a hordas de zombis', 'головоломка с блоками', 'juego de cartas, construir un mazo',
]

test('digging, building and lasting the night lead to the block world in many languages', () => {
  expect(YES.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'blocks' || !r.clear)).toEqual([])
})
test('other games with blocks, mines and houses in them do not', () => {
  expect(NO.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template === 'blocks')).toEqual([])
})

test('every dial is read by the game and every moment is told by it', () => {
  expect(manifest.look).toBe('blocky')
  expect(manifest.without ?? []).toEqual([])
  expect(manifest.dials!.length).toBeGreaterThanOrEqual(6)
  for (const d of manifest.dials!) expect(code, d.key).toMatch(new RegExp(`['"\`]${d.key}['"\`]`))
  for (const m of manifest.moments!) expect(code, m.key).toMatch(new RegExp(`moment\\('${m.key}'`))
  // And no moment is told that is not in the list.
  const told = [...code.matchAll(/ctx\.moment\('([a-z-]+)'/g)].map((m) => m[1]!)
  expect(told.filter((k) => !manifest.moments!.some((m) => m.key === k))).toEqual([])
})

test('sentences about this game find their moment', () => {
  const name = (r: Rule) => (r.when.on === 'moment' ? `${r.when.key} ${r.when.nth}` : r.when.on)
  const read = (s: string) => rulesInPrompt(s, manifest.moments!).map(name)
  for (const [said, key] of [
    ['Every beacon you light gives 500 points.', 'beacon 1'], ['Lighting a beacon gives 500 points.', 'beacon 1'], ['When all four beacons burn you get 900 points.', 'all-beacons 1'],
    ['When the first night begins it starts to rain.', 'night 1'], ['When it gets dark, show "Get home".', 'night 1'], ['When you survive a night you get 200 points.', 'morning 1'], ['When morning comes you are healed.', 'morning 1'],
    ['Finding opal gives 300 points.', 'opal 1'], ['When you mine gold you get double score for 30 seconds.', 'gold 1'], ['When you enter the mine it gets foggy.', 'cave 1'], ['Every tenth block placed gives 50 points.', 'build 10'],
    ['Whoever beats the beast gets 5000 points.', 'beast-beaten 1'], ['When your health is low you get an extra life.', 'low-health 1'], ['Cuando se enciende un faro ganas 500 puntos.', ''],
  ] as const) expect([said, read(said)]).toEqual([said, key ? [key] : []])
  // A card pack finds its moment as well. But in a description it is no rule to offer: the AI builds it from the same words.
  for (const [said, key] of [['When all four beacons burn you get a card pack.', 'all-beacons 1'], ['Finding opal gives a card pack.', 'opal 1'], ['Whoever beats the beast gets a card pack.', 'beast-beaten 1']] as const) {
    const { rule } = readRule(said, { symbol: 'coins', economy: blankEconomy(), moments: manifest.moments! })
    expect([said, rule && name(rule), rule?.then.map((t) => t.do)]).toEqual([said, key, ['pack']])
    expect(read(said), said).toEqual([])
  }
})
