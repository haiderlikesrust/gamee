import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { templateFromWords } from '@/lib/server/ai/plan'
import { suggested } from '@/lib/server/ai/plan-economy'
import { readRule } from '@/lib/server/ai/read'
import { plainCode, unwired } from '@/lib/server/ai/wiring'
import { blankEconomy } from '@/lib/rules'
import { manifestSchema } from '@/lib/types'

const dir = path.join(import.meta.dirname, '../games/templates/cards')
const manifest = manifestSchema.parse(JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8')))
const files = readdirSync(dir).filter((f) => f.endsWith('.js')).map((f) => readFileSync(path.join(dir, f), 'utf8')), code = files.join('\n')

const YES = [
  'card game with frogs and wizards', 'a deck builder where i fight 6 innkeepers one after another', 'like hearthstone but with meme animals', 'slay the spire but every enemy is a banker',
  'yu gi oh style duels, summon monsters, life points, trap cards', 'magic the gathering but simple, in a tavern', 'collect cards of my animals and battle other players decks',
  'turn based card battle, draw a card each turn, spend mana, summon creatures to attack the other guy', 'tcg set in a haunted library', 'you sit in a pub and duel strangers with cards, win a new card after every match',
  'pokemon tcg but with cats and frogs', 'a gwent kind of game, gritty, old wood and candles', 'balatro meets my coin mascot', 'un juego de cartas de fantasia con lobos y buhos',
  'duelo de cartas en una taberna, invoca criaturas y gana al rival', 'um jogo de cartas com capivaras magicas', 'monte seu baralho e venca seis rivais', 'un jeu de cartes avec des creatures de la foret',
  'construis ton deck et affronte six adversaires a la taverne', 'ein kartenspiel mit wolfen und eulen', 'baue dein deck und schlag sechs gegner in der kneipe', 'un gioco di carte in una locanda, evoca creature',
  'карточная игра про лесных зверей', 'собери колоду и победи шесть соперников в таверне', 'kart oyunu, ejderhalar ve buyucular', 'gra karciana z wilkami i sowami', 'game kartu dengan naga dan penyihir',
  'game the bai voi rong va phu thuy', '卡牌对战游戏，召唤怪兽', 'カードバトル、ドラゴンを召喚する', '카드 게임 드래곤 소환', 'لعبة ورق مع وحوش وسحرة', 'strategy with cards, 20 cards in the deck, mana grows by one each turn', 'i want a tcg with my community memes',
  'duel an innkeeper with a deck of beasts', 'card battler, each win you add a card to your deck', 'marvel snap clone with crypto people', 'sammelkarten duell im wirtshaus', 'juego tipo hearthstone con perros',
  'duell mit karten gegen den computer, tiere und zauber', 'карточный баттлер с драконами', 'jogo estilo yugioh com sapos', 'spell cards and creature cards, first to zero health loses',
]
/** Right, but the words alone do not settle it, so a model is asked. */
const OPEN = [
  'each player has a hand of five and 30 hp. you play minions and spells until one is dead', 'old tavern, candle light, two players, cards that become animals when you play them',
]
const NO = [
  'poker with bears, all in', 'online casino, slots and blackjack', 'solitaire for my grandma', 'race cars, collect upgrade cards between races', 'survivors like game, pick one of three upgrades every level',
  'shooter where you unlock weapon cards', 'match three jewels, get bonus cards', 'guess the word on the card', 'a mario kart clone with frogs', 'karting with friends on a snowy track',
  'a graphics card runs away from miners, endless runner', 'credit card thief, stealth in a bank at night', 'chess with frogs on a board', 'house of cards city builder', 'post cards from grandma, visual novel',
  'the deck of a pirate ship, sword fight with the captain', 'football stars with sticker album', 'on tiles, my knights and mages take turns moving', 'une course de karts', 'drive a kart', 'karten lesen und im wald ueberleben',
  'treasure map hunt on an island, dig holes', 'memory game, flip two cards and find the pair', 'sword duel at sunset, samurai', 'bank robbery with a stolen credit card', 'sbloccare carte grafiche', 'play magic tricks, puzzle',
  'summon the train, endless runner in tokyo', 'курьер на машине развозит письма',
]

test('cards, decks and duels lead to the card table in many languages', () => {
  expect(YES.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template !== 'cards' || !r.clear)).toEqual([])
  expect(OPEN.filter((p) => templateFromWords(p).template !== 'cards')).toEqual([])
})
test('casinos, karts and other cards do not, without asking', () => {
  expect(NO.map((p) => ({ p, ...templateFromWords(p) })).filter((r) => r.template === 'cards' && r.clear)).toEqual([])
})

/** Said the way a creator says it, and the moment of this game that is meant. */
const SAID: [string, string | null][] = [
  ['when a rival sits down, say "good luck"', 'rival-sits'], ['when the player plays a creature, 10 points', 'creature-played'], ['every 5 spells give 100 points', 'spell'], ['when a spell is cast, 10 points', 'spell'],
  ['when a kindred card wakes up, 50 points', 'kindred'], ['when the table is full of creatures, 500 points', 'full-table'], ['when the player has five creatures, 500 points', 'full-table'],
  ['when an enemy creature dies, 100 points', 'creature-beaten'], ['when a guard falls, 100 points', 'guard-beaten'], ['when the rival has no creatures left, 300 points', 'table-cleared'],
  ['when the player loses a creature, heal 5%', 'creature-lost'], ['when one blow does 30 damage, 500 points', 'big-blow'], ['when a duel reaches round 10, make it dawn', 'late-round'],
  ['when a duel is won, 1000 points', 'duel-won'], ['when the player wins a duel, 1000 points', 'duel-won'], ['wenn ein duell gewonnen ist, 1000 punkte', 'duel-won'], ['cuando gana un duelo, 1000 puntos', 'duel-won'],
  ['when a rival is beaten, 1000 points', 'duel-won'], ['when a duel is won within 7 rounds, 1000 points', 'quick-win'], ['when a duel is won with full health, 1000 points', 'full-health-win'],
  ['when a duel is won with little health left, 1000 points', 'close-win'], ['when the last rival is beaten, 5000 points', 'last-rival'], ['when a duel is lost, give a life', 'duel-lost'],
  ['when the player takes a new card, 100 points', 'card-taken'], ['every 10 creatures beaten give 500 points', 'creature-beaten'], ['when a goal is scored, 1000 points', null],
]
const terms = { symbol: 'MOSS', economy: blankEconomy(), moments: manifest.moments, without: manifest.without }
test('rules in plain words find the moments of this game', () => {
  const key = (s: string) => { const w = readRule(s, terms).rule?.when; return w?.on === 'moment' ? w.key : null }
  expect(SAID.map(([s]) => [s, key(s)])).toEqual(SAID)
  // The table has times of day, but no weather, and the site says so.
  expect(readRule('when a duel is won, make it rain', terms).rule).toBeNull()
  expect(readRule('when a duel is won, make it dawn', terms).rule?.then).toEqual([{ do: 'look', time: 'dawn' }])
})
test('the suggested rules use what happens in it', () => {
  expect(suggested([], blankEconomy().tiers, manifest.moments).rules.map((r) => (r.when.on === 'moment' ? r.when.key : r.when.on))).toEqual(['duel-won', 'quick-win', 'streak'])
})
test('every dial is read by the game and every moment is told by it', async () => {
  expect(manifest).toMatchObject({ look: 'soft', without: ['weather'], packs: [] })
  for (const d of manifest.dials) expect(manifest.params[d.key], d.key).toBeTypeOf('number')
  expect(unwired(manifest, (await Promise.all(files.map(plainCode))).join('\n'))).toEqual([])
  const told = new Set([...code.matchAll(/ctx\.moment\((?:[\w.() ]+\? )?'([a-z-]+)'(?: : '([a-z-]+)')?/g)].flatMap((m) => (m[2] ? [m[1]!, m[2]] : [m[1]!])))
  expect([...told].sort()).toEqual(manifest.moments.map((m) => m.key).sort())
})
