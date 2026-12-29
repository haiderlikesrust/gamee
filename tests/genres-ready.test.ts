import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { expect, test } from 'vitest'
import { sandbox } from './builder-helpers'
import type { TemplateId } from '../src/lib/types'

// The kind of game that is read when all our finished games are there. One level, one enemy or one word about the look
// must not decide about a game that was named.

const HOME = process.cwd(), root = sandbox({ AI_MODE: 'demo' })
rmSync(path.join(root, 'games/templates'), { recursive: true, force: true })
cpSync(path.join(HOME, 'games/templates'), path.join(root, 'games/templates'), { recursive: true })
// Without its engine a game that is drawn like a photo or in blocks does not count as ready.
mkdirSync(path.join(root, 'public/engine/v1'), { recursive: true })
for (const file of ['engine-real.js', 'engine-blocky.js']) writeFileSync(path.join(root, 'public/engine/v1', file), '')
const { besideIn, kindSaid, templateFromWords } = await import('../src/lib/server/ai/plan')

const OURS: [TemplateId, ...prompts: string[]][] = [
  ['fps', 'war game', 'modern war game with guns', 'zombie game', 'zombie survival game with guns', 'top down shooter', 'shooter with a tank level', 'Shooter with chess pieces as enemies', 'Shooter on a farm, 12 waves of aliens, 3 cows to protect, pumpkins explode', 'Shooter with a spaceship you fly between levels',
    'Shooter "Dust Devils". Heroes: Mara (sniper, 80 health), Boz (tank, 200 health), Lin (medic). Boss: The Mayor, 3 phases.', 'pepe vs wojak shooter', 'humans vs zombies shooter', '1v1 me shooter', 'dogs that shoot cats', 'fortnite style graphics shooter', 'my token GOLF is a shooter', 'schiesspiel mit zombies', 'ok hear me out frogs shooting jeets', 'gun down hordes of clowns', 'fps mit panzern', 'shooter where the boss is a wrestling champion'],
  ['football', 'shoot goals and win', 'shoot the ball into the goal', 'first person football', 'doge vs pepe football', 'football in a blocky world', 'futball game'],
  ['slasher', 'beat hordes of goblins with a two handed sword'], ['racer', 'taxi race in rainy london', 'bumper cars race in a fun park', 'a race between tractors on a farm', 'first person racing game', 'racing game with music and a dj', 'bulls vs bears racing', 'racng game'],
  ['puzzle', 'Puzzle with farm animals, 100 levels', '$KART puzzle game', 'first person puzzle game'], ['cards', 'my coin RUNNER is a card game', 'bulls vs bears card game', 'card game with tycoon parts'], ['dash', 'naruto endless runner'],
  ['blocks', 'blocky survival with zombies at night, farming, taming wolves and fishing', 'block survival with farming', '1v1 me in minecraft'], ['royale', 'zombie royale', 'squid game style battle royale', 'bulls vs bears battle royale', 'space battle royale', '来一个大逃杀游戏吧'], ['towers', 'plants vs zombies with cactus and cowboys', 'plants that shoot zombies', 'tower defense with chess pieces'],
]
test.each(OURS.flatMap(([kind, ...prompts]) => prompts.map((p) => [p, kind] as const)))('%s: %s', (prompt, kind) => {
  const said = kindSaid(prompt)
  expect([said.template, said.other, said.clear || said.alone]).toEqual([kind, null, true])
})

test('a kind that is none of ours stays that kind', () => {
  for (const [prompt, kind] of [['a chess game', 'tactics'], ['farming game', 'farm'], ['a farm game with a shooter part', 'farm'], ['mini golf with ramps', 'golf'], ['vampire survivors clone', 'survivors'], ['tank battle in a ruined city', 'tanks'], ['turn based war game', 'tactics'], ['racing tycoon', 'tycoon'], ['burger drive thru, serve customers', 'tycoon'], ['tekken clone', 'fighter']] as const) expect([prompt, kindSaid(prompt).template]).toEqual([prompt, kind])
  for (const prompt of ['slot machine game with my coin', 'a poker game', 'city builder with traffic']) expect([prompt, kindSaid(prompt).other]).toEqual([prompt, expect.any(String)])
})
test('words about money, slang and two names alone decide nothing', () => {
  for (const prompt of ['make money game', 'players make money playing', 'wen game wen lambo', 'jeets vs diamond hands', 'cats that throw bombs', 'drive through the blocks of New York']) expect([prompt, templateFromWords(prompt).clear, kindSaid(prompt).alone]).toEqual([prompt, false, false])
})
test('what stands beside our game and is none of ours is known by its words', () => {
  expect(besideIn('shooter with fishing and a tank level')).toEqual(expect.arrayContaining([{ kind: 'farm', words: 'fishing' }, { kind: 'tanks', words: 'tank' }]))
  for (const [prompt, words] of [['card game with a quiz', 'quiz'], ['battle royale with hide and seek', 'hide and seek'], ['shooter with flying sections', 'flying']] as const) expect(besideIn(prompt).map((b) => b.words)).toContain(words)
  for (const prompt of ['zombie shooter in a castle', 'blocky 1v1 shooter', 'fishing game', 'racing game, no fishing', 'shooter with witches and potions', 'shooter with a big robot', 'tower defence with 3 paths and flying enemies', 'card battle with fishing cats', 'shooter with boxing gloves as weapon', 'shooter in a comic book shop, paper flies around']) expect([prompt, besideIn(prompt)]).toEqual([prompt, []])
})
test('what may be a second game is left to a model, and still counts as ours', () => {
  for (const prompt of ['shooter with cards', 'candy crush with towers']) expect([prompt, templateFromWords(prompt).clear, kindSaid(prompt).alone]).toEqual([prompt, false, true])
})
