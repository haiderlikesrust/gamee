import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { suggested } from '@/lib/server/ai/plan-economy'
import { readRule } from '@/lib/server/ai/read'
import { plainCode, unwired } from '@/lib/server/ai/wiring'
import { blankEconomy } from '@/lib/rules'
import { manifestSchema } from '@/lib/types'

const dir = path.join(import.meta.dirname, '../games/templates/puzzle')
const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')))
const files = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8'))

const YES = [
  'match three gems with my frogs', 'swap two jewels to line up three of the same', 'candy crush but with my coin', 'a calm puzzle game for the evening', 'gems on a tray, four in a row make a special stone',
  'something like bejeweled with chain combos', 'swap neighbours, make three in a row, clear the ice', 'drag the fruits around so that three of a kind disappear', 'you have twenty moves to clear the board of jewels',
  'colourful crystals on a grid, long chains pay more points', 'a brain teaser with tiles', 'a match 3 game with diamonds and rubies', 'line up sweets of the same colour before you run out of moves',
  'a jeweller at night sorts gems on a tray', 'gem puzzle with my cat coin', 'swap crystals and set off long chain reactions',
  'tausche edelsteine und bringe drei gleiche in eine reihe', 'ein ruhiges rätselspiel mit bunten steinen', 'drei gewinnt mit diamanten',
  'juego de unir tres gemas iguales', 'intercambia joyas para hacer filas de tres', 'un rompecabezas tranquilo con piedras de colores',
  'un jeu où il faut aligner trois bijoux', 'échanger des pierres précieuses pour en aligner trois', 'casse-tête avec des bonbons',
  'jogo de combinar três doces iguais', 'troque as joias para formar linhas', 'quebra-cabeça com pedras coloridas',
  'un gioco dove allinei tre gemme uguali', 'scambia le gemme e fai combinazioni', 'rompicapo con caramelle',
  'три в ряд с драгоценными камнями', 'головоломка с кристаллами', 'меняй камни местами, собирай три одинаковых',
  'üç taş eşleştirme oyunu', 'aynı renkte üç şekeri yan yana getir', 'bulmaca oyunu, mücevherler',
  'gra logiczna, połącz trzy klejnoty', 'układanka z kolorowymi kamieniami',
  'permainan mencocokkan tiga permata', 'trò chơi xếp kim cương', 'xếp ba viên kẹo giống nhau',
  '三消游戏 宝石', '消消乐', 'パズルゲーム 宝石を三つ揃える', '宝石を入れ替えて消すゲーム', '보석 세 개를 맞추는 퍼즐', '캔디 크러쉬 같은 게임',
]
/** Gems, stones, rows and puzzles that belong to another kind of game. */
const NO = [
  'mine for diamonds in a block world', 'a jump and run where you collect gems', 'steal the jewels from the museum and drive away', 'collect cards and build a deck of gem stones', 'dungeon with crystals and a dragon at the end',
  'a card battle, three rows of creatures', 'chess with my frogs, one move each', 'a puzzle platformer with doors and switches', 'race down the crystal canyon', 'three enemies in a row come at you, slash them',
  'an escape room with a killer in the dark', 'run a jewellery shop, serve customers and get rich', 'shoot the crystals off the alien ships', 'tower defense, protect the big gem from waves', 'tap the notes in three lanes to the beat',
  'golf over nine holes with diamonds', 'football, three against three', 'correr y recoger gemas sin caer', 'defiende la gema de los monstruos con torres', 'курьер собирает алмазы на крышах', 'kartenspiel mit edelsteinen und drachen', 'jeu de course dans une mine de diamants',
  'a jeweller robs trains in the wild west', 'boss fights in a crystal cave with a sword', 'idle diamond mine, buy upgrades', 'match the outfit to the runway and drive the limousine', 'swap between two characters and shoot aliens', 'three laps around a frozen lake',
]

test('gems, sweets and three in a row lead to the gem tables in many languages', () => {
  expect(YES.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'puzzle' || !r.clear)).toEqual([])
})
/** Said the way a creator says it, and the moment of this game that is meant. */
const SAID: [string, string | null][] = [
  ['when a tray is finished, 1000 points', 'tray-done'], ['when a level is cleared, 1000 points', 'tray-done'], ['when someone finishes a puzzle, 1000 points', 'tray-done'], ['wenn ein tablett geschafft ist, 1000 punkte', 'tray-done'], ['cuando se completa un nivel, 1000 puntos', 'tray-done'],
  ['when a level is finished with three stars, 1000 points', 'three-stars'], ['every third star stone gives 1000 points', 'star-stone'], ['when an opal is made, 1000 points', 'opal-made'], ['when a brass key is delivered, 1000 points', 'key-delivered'], ['when a piece of ice is cleared, 1000 points', 'ice-cleared'],
  ['when two special stones are swapped, 1000 points', 'stones-paired'], ['when a rough stone splits, 1000 points', 'rough-split'], ['when all thirty trays are finished, 1000 points', 'order-finished'],
  ['when a chain reaction happens, 1000 points', 'chain-reaction'], ['when a chain reaction happens, everything is 50% faster for 10 seconds', 'chain-reaction'],
  ['when a dragon lands on the table, 1000 points', null],
]
test('rules in plain words find the moments of this game', () => {
  const terms = { symbol: 'MOSS', economy: blankEconomy(), moments: manifest.moments, without: manifest.without }
  const key = (s: string) => { const w = readRule(s, terms).rule?.when; return w?.on === 'moment' ? w.key : null }
  expect(SAID.map(([s]) => [s, key(s)])).toEqual(SAID)
  expect(readRule('when an opal is made, everything is 50% faster for 10 seconds', terms).rule?.then).toEqual([{ do: 'boost', what: 'speed', times: 1.5, seconds: 10 }])
  expect(readRule('when an opal is made, special stones are twice as strong for 20 seconds', terms).rule?.then).toEqual([{ do: 'boost', what: 'damage', times: 2, seconds: 20 }])
  expect(readRule('when an opal is made, the brass key is twice as strong for 20 seconds', terms).rule?.then[0]?.do).not.toBe('boost')
  // No sky over the table and nobody with health at it, and the site says so.
  for (const s of ['when a tray is finished, make it rain', 'when a tray is finished, make it night', 'when a tray is finished, heal 50%']) expect(readRule(s, terms).rule, s).toBeNull()
})
test('the suggested rules use what happens on a tray', () => {
  expect(suggested([], blankEconomy().tiers, manifest.moments).rules.map((r) => (r.when.on === 'moment' ? r.when.key : r.when.on))).toEqual(['tray-done', 'chain-reaction', 'streak'])
})
test('the check of a launch finds every dial, moment and place in the code', async () => {
  expect(manifest).toMatchObject({ look: 'soft', without: ['time', 'weather', 'heal'], packs: [] })
  expect(unwired(manifest, (await Promise.all(files.map(plainCode))).join('\n'))).toEqual([])
})
test('other games with gems, rows and puzzles in them do not', () => {
  expect(NO.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template === 'puzzle')).toEqual([])
})
