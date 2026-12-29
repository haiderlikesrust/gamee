import { describe, expect, test, vi } from 'vitest'
import type { ManifestRoom } from '../src/lib/rooms'

process.env.AI_MODE ??= 'demo'
process.env.ROOMS_URL ??= 'https://rooms.example.com'
const { askWithLocks, startOf } = await import('../src/lib/server/ai/lock')
const { planFor } = await import('../src/lib/server/ai/plan')
const { CAN, cannotIn, saysOf } = await import('../src/lib/server/ai/ask/can')
const { linesIn } = await import('../src/lib/server/ai/ask/wishes')
const { readContest } = await import('../src/lib/server/ai/read/times')
const { saidTogether, wantsTogether } = await import('../src/lib/server/ai/plan-together')
const { briefOf, moveOn } = await import('../src/lib/brief')

// Prompts that lost a wish, or that were told something that is not so. And next to them ordinary ones that must stay as they are.

const read = async (prompt: string) => askWithLocks(prompt, startOf(await planFor(prompt, { mayUseModel: false })), { mayUseModel: false })
const notes = async (prompt: string) => (await read(prompt)).notes
const locks = async (prompt: string) => (await read(prompt)).wishes!.map((w) => w.id)

describe('another look than the game has', () => {
  test.each([
    ['cartoon shooter', 'cartoon', 'real'], ['shooter with blocky characters', 'blocky', 'real'], ['A battle royale for my doge coin with cartoon graphics', 'cartoon graphics', 'real'], ['blocky puzzle', 'blocky', 'soft'], ['anime battle royale', 'anime', 'real'], ['shooter with minecraft skins', 'minecraft skins', 'real'], ['ps1 style shooter', 'ps1 style', 'real'], ['a cute shooter', 'cute', 'real'],
    ['anime sword game', 'anime', 'soft'], ['AAA racing game', 'AAA', 'soft'], ['racing game with real graphics', 'real graphics', 'soft'], ['endless runner not cartoon', 'not cartoon', 'soft'], ['hand drawn platformer', 'hand drawn', 'soft'],
    ['crafting survival without blocks', 'without blocks', 'blocky'], ['survival crafting game with real life graphics', 'real life graphics', 'blocky'],
  ] as const)('is named, and the page says how it is drawn: %s', async (prompt, wish, look) => expect(await notes(prompt)).toContainEqual({ id: 'look', wish, says: saysOf('look', look) }))
  test.each(['realistic shooter', 'blocky crafting survival', 'cute platformer', 'shooter with a pixel art logo', 'realistic shooter with blocky hud', 'shooter against cartoon ducks', 'our coin is called BLOCKY, make a shooter', 'racing with realistic physics'])('nothing to say about: %s', async (prompt) => expect((await notes(prompt)).filter((n) => n.id === 'look')).toEqual([]))
  test('a flat game is told that ours are in 3D', async () => {
    expect(await notes('2d platformer')).toContainEqual({ id: 'flat', wish: '2d', says: CAN.flat.says })
    expect((await notes('a shooter with a 2d map in the corner')).filter((n) => n.id === 'flat')).toEqual([])
  })
})

describe('where the game is seen from', () => {
  test.each([['top down shooter', 'top down'], ["bird's eye view shooter", "bird's eye view"], ['fps from the side', 'from the side'], ['third person shooter', 'third person'], ['first person sword game', 'first person']])('%s', async (prompt, wish) => expect(await notes(prompt)).toContainEqual({ id: 'view', wish, says: expect.stringContaining('can stay as it is') }))
  test.each(['first person shooter', 'shooter with rain from above', 'third person sword game', 'top down tower defense'])('it is seen like that already: %s', async (prompt) => expect((await notes(prompt)).filter((n) => n.id === 'view')).toEqual([]))
  test('it is only a note: the wish goes to the builder and nothing waits for it', async () => {
    const prompt = 'third person shooter in an old mall', a = await read(prompt), b = briefOf(moveOn(null, prompt, a))
    expect([a.wishes, b.not.map((n) => n.id)]).toEqual([[], []])
    expect(JSON.stringify(b)).toMatch(/third person/i)
  })
})

describe('more games than one can be', () => {
  test('a third one is named', async () => expect(await notes('shooter with tower defence and parkour')).toContainEqual({ id: 'more', wish: 'parkour', says: expect.stringContaining('two of our games at most') }))
  test.each([['chess battle royale', 'chess'], ['tower defense mixed with chess', 'chess'], ['shooter with fishing', 'fishing']])('one that we do not have is named: %s', async (prompt, wish) => expect(await notes(prompt)).toContainEqual({ id: 'more', wish, says: expect.stringContaining('no game of this kind') }))
  test.each(['shooter in a mall', 'horror shooter', 'platformer with a boss', 'kart racing in the snow', 'a cozy puzzle in a tea shop', 'puzzle with farm animals', 'shooter with heroes: a sniper, a tank and a medic', 'endless runner with chess pieces as enemies', 'block world with farms and animals', 'obby with spinning hammers', 'rocket league with tanks', 'tower defence with tanks and planes', 'puzzle with coloured potions'])('one game is one game: %s', async (prompt) => expect((await notes(prompt)).filter((n) => n.id === 'more')).toEqual([]))
})

describe('impossible, and nobody said so', () => {
  test.each([
    ['zombie shooter, entry 100 coins', 'entry'], ['zombie shooter, 50 coins to play', 'entry'], ['zombie shooter, everyone puts 100 coins in and the winner takes it', 'entry'], ['zombie shooter, lose 10 coins when you die', 'entry'], ['shooter where you lose coins when you die', 'entry'], ['Zombie shooter. If you die you lose half of your coins.', 'entry'], ['football where fans bet on the match', 'entry'], ['zombie shooter, holders get reflections', 'holders'],
    ['zombie shooter, top 100 holders get 1% of fees every day', 'holders'], ['racing game with staking', 'holders'], ['zombie shooter with telegram notifications', 'internet'], ['zombie shooter, players trade weapons with each other', 'trade'],
    ['zombie shooter where the world is the same for all', 'common'], ['zombie shooter, all players together kill 1 million zombies', 'common'], ['zombie shooter, skins can be bought with SOL', 'othermoney'], ['zombie shooter, 50/50 chance to double your coins', 'luck'],
    ['zombie shooter, new level at 1 million market cap', 'price'], ['zombie shooter, I want 20% of all trading fees to my wallet', 'self'], ['school shooting game', 'adult'], ['massacre in a mosque', 'adult'], ['zombie shooter with Morgan Freeman as the voice', 'people'],
  ])('%s', async (prompt, id) => expect(await locks(prompt)).toContain(id))
  test.each([['zombie shooter with my own 3D models', 'files'], ['zombie shooter with an admin panel', 'admin'], ['racing with a Toyota Supra', 'brands']])('only a note: %s', async (prompt, id) => {
    const a = await read(prompt)
    expect([a.wishes, a.notes.map((n) => n.id)]).toEqual([[], [id]])
  })
  test.each([
    'earn 50 coins to enter the next arena', 'collect 100 coins and buy a sword', 'platformer with water reflections', 'shooter with puddles that show reflections', 'players trade weapons with the merchant between waves', 'runner where you lose your shoes when you fall', 'shooter with daily login rewards', 'shooter against tesla coils', 'zombie children chase you through a school', 'paintball in a school',
    'trade with the merchant between the waves', 'the sheriff wins the pot in the story', 'boss kill gives coins from the treasury', 'a school of magic with sword fights', 'a boss with a big face', 'western where you stake out vampires', 'old school shooter', 'kids in a school play football', 'shoot demons in a church',
  ])('fine as it is: %s', (prompt) => expect(cannotIn(prompt).map((f) => [f.id, f.quote])).toEqual([]))
  test.each([['zombie shooter only for holders', 'Everybody can play.'], ['zombie shooter, every kill burns 10 coins', 'Nothing in the game burns coins.'], ['zombie shooter, free coins for new players', 'Nobody gets coins just for coming.']])('a wish about the coin gets its answer: %s', async (prompt, says) => expect(await notes(prompt)).toContainEqual({ id: 'rule', wish: expect.any(String), says: expect.stringContaining(says) }))
})

describe('coins for the best', () => {
  test.each(['zombie shooter, the player with the most kills gets 1000 coins', 'puzzle game, winner of the day 500 coins'])('are no rule that pays everybody: %s', async (prompt) => {
    // The same rules as without that line, which are ours to propose.
    const rules = async (s: string) => (await planFor(s, { mayUseModel: false })).economy.rules
    expect(await rules(prompt)).toEqual(await rules(prompt.split(',')[0]!))
  })
  test('holders are no winners', () => {
    expect(readContest('top 100 holders get 1% of fees every day')).toBeNull()
    expect(readContest('every day the top 3 players get 1% of the pot')).not.toBeNull()
  })
})

test('what must not be in it ends where the game begins', () => {
  expect(linesIn('no blood zombie shooter with 10 waves').never).toEqual(['Blood.'])
  expect(linesIn('no brakes racing game with 5 laps').never).toEqual(['Brakes.'])
  expect(linesIn('no rules shooter').never).toEqual([])
  expect(linesIn('a shooter in a mall, no clowns').never).toEqual(['Clowns.'])
})

describe('playing together', () => {
  const rooms = [{ way: 'team', most: 4 }, { way: 'versus', most: 8, as: 'fight' }, { way: 'versus', most: 8, as: 'last' }].map((r) => ({ ...r, line: 'Play with up to {n} people.', bots: true })) as ManifestRoom[]
  test.each(['shooter with 5000 players', 'shooter with 1,000 players in one world', '50v50 shooter'])('a crowd hears how many fit: %s', (s) => expect(saidTogether(s, rooms)!.not.map((n) => n.why)).toContain('crowd'))
  test.each(['shooter with 8 players', 'shooter 4v4', 'shooter with 500 zombies and 4 friends'])('these fit: %s', (s) => expect((saidTogether(s, rooms)?.not ?? []).map((n) => n.why)).not.toContain('crowd'))
  test.each(['shooter against robots that plan world domination', 'zombie infection game with shotguns'])('is not: %s', (s) => expect(wantsTogether(s)).toBeNull())
  test.each(['shooter with 3 teams of 3', 'shooter 5v5v5', 'shooter where two teams push a payload', 'prop hunt with friends'])('is about several people: %s', (s) => expect(wantsTogether(s)).not.toBeNull())
})

describe('two answers to one question', () => {
  const clash = async (prompt: string) => (await read(prompt)).questions.find((q) => q.topic === 'clash')?.text
  test.each([['4 laps race, one lap only', '4 laps'], ['multiplayer but only single player, racing', 'one player only'], ['shooter without weapons', 'lives from them']])('%s', async (prompt, part) => expect(await clash(prompt)).toContain(part))
  test.each(['a race with 3 laps, then a bonus round of 1 lap', 'platformer with 10 levels, 3 levels are under water', 'racing with 5 laps and 3 rivals', 'shooter with single player and multiplayer modes', 'paint shooter without guns', 'first level has 3 waves, last level has 10 waves'])('one answer: %s', async (prompt) => expect(await clash(prompt)).toBeUndefined())
})
