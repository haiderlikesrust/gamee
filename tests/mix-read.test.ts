import { cpSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, test } from 'vitest'
import { sandbox } from './builder-helpers'
import { fitOf, looksDiffer, mixLine, mixWarning, secondIn, type MixChoice } from '../src/lib/mix'
import { manifestSchema, type TemplateId } from '../src/lib/types'

// Whether a description mixes two of our games. Rather one too few than one too many: an ordinary description must
// come out exactly as before, and a mix that is missed is built as it always was.

const HOME = process.cwd()
const manifests = Object.fromEntries((['fps', 'slasher', 'racer', 'runner', 'royale', 'dash', 'towers', 'blocks', 'puzzle', 'carball', 'football', 'cards'] as TemplateId[]).map((id) => [id, manifestSchema.parse(JSON.parse(readFileSync(`games/templates/${id}/manifest.json`, 'utf8')))]))
const READY = Object.keys(manifests) as TemplateId[]
const root = sandbox({ AI_MODE: 'demo' })
rmSync(path.join(root, 'games/templates'), { recursive: true, force: true })
cpSync(path.join(HOME, 'games/templates'), path.join(root, 'games/templates'), { recursive: true })
const { deniedIn, isOneGame, mixFor, mixInWords } = await import('../src/lib/server/ai/mix-read')
const { PROMPTS, BETTER, MIXED } = await import('../src/lib/server/docs-examples')

/** [the description, which leads, which is second] */
const MIXES: [string, TemplateId, TemplateId][] = [
  ['karts with weapons on them that shoot each other', 'racer', 'fps'],
  ['a runner where you solve puzzles', 'dash', 'puzzle'],
  ['tower defence where you also shoot yourself with a gun', 'towers', 'fps'],
  ['cards that move an army on a battlefield', 'cards', 'towers'],
  ['racing game with parts of a shooter', 'racer', 'fps'],
  ['shooter but you build walls out of blocks', 'fps', 'blocks'],
  ['football match with sword fights', 'football', 'slasher'],
  ['Minecraft with guns', 'blocks', 'fps'],
  ['battle royale on race cars', 'royale', 'racer'],
  ['Minecraft meets Fortnite', 'blocks', 'royale'],
  ['guns in a racing game', 'racer', 'fps'],
  ['A racing game where you can shoot the other drivers with rockets and machine guns', 'racer', 'fps'],
  ['Mario Kart meets Call of Duty', 'racer', 'fps'],
  ['a mix of a shooter and a racing game', 'fps', 'racer'],
  ['a shooter and a racing game, mostly racing', 'racer', 'fps'],
  ['Mostly a racing game, and in between you shoot zombies', 'racer', 'fps'],
  ['A sword fighting game with puzzle rooms between the fights', 'slasher', 'puzzle'],
  ['Endless runner where you fight with swords', 'dash', 'slasher'],
  ['I want a card game mixed with tower defense', 'cards', 'towers'],
  ['Rocket League with guns', 'carball', 'fps'],
  ['A battle royale where you build walls and forts', 'royale', 'blocks'],
  ['A platformer where you drive karts between the islands', 'runner', 'racer'],
  ['You drive a kart through the desert and shoot the other racers.', 'racer', 'fps'],
  ['build a tower defence game but I can also jump in as a first person shooter', 'towers', 'fps'],
  ['Solve puzzles in an endless runner', 'dash', 'puzzle'],
  ['Dark Souls but with deck building', 'slasher', 'cards'],
  // Joined in so many words, so weaker words for a half are enough.
  ['Realistic football mixed with blocks', 'football', 'blocks'],
  ['football game with parts of the block world', 'football', 'blocks'],
  ['football but everything is made of blocks, realistic', 'football', 'blocks'],
  ['combine racing and shooting', 'racer', 'fps'],
  ['racing + shooting', 'racer', 'fps'],
  ['cardgame plus fps', 'cards', 'fps'],
  ['game fusion: football and sword fighting', 'football', 'slasher'],
  ['a fusion of tower defense and shooter', 'towers', 'fps'],
  ['A battle royale with cars you can drive', 'royale', 'racer'],
  ['Fortnite with cars', 'royale', 'racer'],
  ['fortnite but its sword fighting only', 'royale', 'slasher'],
  ['endless runner where you also fight samurai with a katana', 'dash', 'slasher'],
  ['bloons td but with cards you draw', 'towers', 'cards'],
  ['kingdom rush meets clash royale', 'towers', 'cards'],
  ['tower defense where i fight with a sword in between the towers', 'towers', 'slasher'],
  ['Racing game. You also have a sword and can hit the other drivers', 'racer', 'slasher'],
  // What is named first leads, and the look that was asked for decides before "X in a Y".
  ['half shooter half racing', 'fps', 'racer'],
  ['a shooter that turns into a racing game after every wave', 'fps', 'racer'],
  ['realistic football in a Minecraft world', 'football', 'blocks'],
  // Forbidden is one thing, and what stands beside it another.
  ['a shooter without puzzles, but with parts of a racing game', 'fps', 'racer'],
  ['not only a racing game but a shooter too', 'racer', 'fps'],
]
/** Somebody rules the second one out. It must never be built against their word. */
const FORBIDDEN = [
  "racing game. don't add guns", 'racing game, dont want guns', 'racing game, please leave out guns', 'racing game but guns are not allowed', 'racing game, guns are forbidden', 'shooter, but dont put racing cars in it',
  'platformer. I hate puzzles', 'racing game, no weapons, no guns, no swords', 'a card game, swords would be boring', 'endless runner without shooting or guns', 'football game, never with guns', 'racing game nobody has a gun',
  'a racing game without guns, swords or puzzles', 'a racing game mixed with nothing, so no shooter', 'a shooter instead of a racing game', 'i dont want a shooter, i want a racing game', "A racing game. Guns shouldn't be in it", 'racing game, do not include a shooter part', 'football, swords are not allowed',
]
const ORDINARY = [
  // A theme, an enemy, a thing, a name or a comparison is no second game.
  'trading card game about football stars, build your deck', 'card game about soccer players', 'shooter called Tower Defense Squad', 'my coin is called RACER, make a shooter where you defend the moon', 'card game with knights with swords and dragons',
  'battle royale with swords, bows and guns', 'battle royale with katanas to loot', 'sudoku with a sword theme', 'match three with football players', 'football with a sword as trophy', 'shooter with double jump', 'arena shooter with wall jumps and double jumps like quake',
  'for fans of racing games: a tower defense', 'my last game was a shooter, this one is a racing game', 'better than any shooter: a puzzle game', 'GUNS coin. a chill puzzle game about matching flowers', 'tower defence with knights with swords and archers', 'tower defense, my towers are puzzle pieces',
  'tower defence where racers in cars attack the base', 'td game where the enemies are race cars', 'card battler with guns and gangsters', 'card game where you summon warriors with swords', 'hero shooter with a guy who has a sword', 'call of duty with a sword as secret weapon', 'jumping game with swords as platforms',
  'runner where you dodge guns and lasers', 'puzzle where you drive the cars out of the parking lot', 'shooter, the puzzle is to find the exit', 'sword fighting game with a double jump', 'zombie shooter where you build walls to protect the house', 'racing game for people who love puzzles of upgrades', 'Battle royale on an island with cars to drive around',
  'a racer with a shop', 'shooter with a card pack', 'football with power ups', 'like Rocket League', 'Mario Kart in space', 'zombie shooter in a castle', 'battle royale with guns', 'tower defence with a boss',
  'a football shooter who must score', 'racing, no guns', 'a shooter, not a racing game', 'platformer with coins', 'A shooter that looks like Minecraft', 'A shooter in Minecraft style', 'A racing game with Call of Duty graphics',
  'endless runner where you jump over trains', 'a racing game against time with boosts', 'a platformer with a puzzling story', 'tower defence where towers shoot at waves of zombies', 'first person sword fighting',
  'a shooter where you defend the base against waves', 'a shooter with cars parked in the street', 'Car football with karts', 'Football with race cars', 'A shooter where shooting stars fall and you race against the clock',
  'drive the enemy back with your rifle', 'Shooter in a football stadium', 'A game where you build a team and score goals', 'Block world where you mine ore and fight monsters with a sword', 'bubble shooter', 'a puzzle platformer',
  'A shooter. After each boss the player can open a pack of Pokemon cards.', 'A zombie shooter. Every 100 boss kills buy back and burn GOW.', 'racing without guns or weapons', 'A shooter with upgrades where you pick a card after each wave', 'an endless runner in a jungle with a gun shop',
  // One of these is none of ours. The question before the launch says so, and nothing is mixed quietly.
  'A farm game with a shooter part', 'A rhythm game with racing and shooting', 'GTA with racing and shooting',
]

describe('what is a mix', () => {
  test.each(MIXES)('%s', (prompt, main, second) => { expect(mixInWords(prompt, READY)).toMatchObject({ main, second }) })
  test.each(ORDINARY)('no mix: %s', (prompt) => { expect(mixInWords(prompt, READY)).toBeNull() })
  test.each(FORBIDDEN)('ruled out: %s', (prompt) => { expect(mixInWords(prompt, READY)).toBeNull() })
  test('what the page says about a pair is read back as that pair', () => {
    for (const main of READY) for (const second of READY) if (main !== second && !isOneGame(main, second)) expect([mixLine({ main, second }), mixInWords(mixLine({ main, second }), READY)]).toEqual([mixLine({ main, second }), expect.objectContaining({ main, second })])
  })
  test('no example of the docs is one', () => {
    for (const text of [...PROMPTS.map((p) => p.prompt), ...BETTER.flatMap((b) => [b.weak, b.strong])]) expect([text, mixInWords(text, READY)]).toEqual([text, null])
    expect(mixInWords(MIXED, READY)).toMatchObject({ main: 'racer', second: 'fps' })
  })
  test('of the ideas on the create page only the two that are meant as one', () => {
    const page = readFileSync(path.join(HOME, 'src/app/create/game-step.tsx'), 'utf8')
    const ideas = [...page.matchAll(/\{ label: '([^']+)', prompt: '([^']+)' \}/g)].map(([, label, prompt]) => [label, mixInWords(prompt!, READY)] as const)
    expect(ideas).toHaveLength(6)
    expect(ideas.flatMap(([label, m]) => (m ? [[label, m.main, m.second]] : []))).toEqual([['Karts with cannons', 'racer', 'fps'], ['The locked clock tower', 'runner', 'puzzle']])
  })
  test('what is ruled out is known, so no model can bring it back', () => {
    expect(deniedIn("racing game. don't add guns", READY)).toEqual(['fps'])
    expect(deniedIn('racing game with guns', READY)).toEqual([])
  })
  test('nothing with a game that is not there', () => { expect(mixInWords('karts with weapons on them that shoot each other', ['racer', 'runner'])).toBeNull() })
  test('of three the one that leads and one more', () => {
    const m = mixInWords('A racing game with guns, and you also solve puzzles', READY)!
    expect(m.main).toBe('racer')
    expect(m.second).not.toBe('racer')
  })
  test('a long text is read fast', () => {
    const long = `${'a shooter with karts and swords and towers that build blocks '.repeat(33)}`.slice(0, 2000), t = performance.now()
    mixInWords(long, READY)
    expect(performance.now() - t).toBeLessThan(1500)
  })
})

describe('what the creator pressed', () => {
  const read = { main: 'racer', second: 'fps', words: { main: 'karts', second: 'guns' } } as const
  const by = (choice?: MixChoice, start?: TemplateId) => mixFor(read, { choice, start })
  test('nothing: as it was read', () => { expect(by()).toEqual({ ...read, fit: 'well' }) })
  test('the other one first', () => { expect(by({ lead: 'fps' })).toEqual({ main: 'fps', second: 'racer', turned: true, fit: 'some', words: { main: 'guns', second: 'karts' } }) })
  test('only one of them', () => {
    expect(secondIn(by({ lead: 'racer', only: true }))).toBeNull()
    expect(by({ lead: 'fps', only: true })).toMatchObject({ main: 'fps', only: true })
  })
  test('a press for another pair counts for nothing', () => { expect(by({ lead: 'cards', only: true })).toEqual({ ...read, fit: 'well' }) })
  test('a base they chose leads, and a third one ends the mix', () => {
    expect(by({ lead: 'racer' }, 'fps')).toMatchObject({ main: 'fps', second: 'racer' })
    expect(by(undefined, 'runner')).toBeUndefined()
    expect(mixFor(null, { choice: { lead: 'racer' } })).toBeUndefined()
  })
})

describe('what is said about it', () => {
  test('every pair has words, and none of them a dash or a promise', () => {
    for (const main of READY) for (const second of READY) {
      if (main === second) continue
      const said = [mixLine({ main, second }), mixWarning({ main, second, fit: fitOf(main, second) }) ?? ''].join(' ')
      expect(said).not.toMatch(/[–—]| - |undefined|the second game|great|perfect|amazing/)
    }
  })
  test('the looks are those of the manifests', () => {
    for (const a of READY) for (const b of READY) expect([a, b, looksDiffer(a, b)]).toEqual([a, b, manifests[a]!.look !== manifests[b]!.look])
  })
})
